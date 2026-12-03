import { useMemo, useState } from 'react';
import { deriveChecklist, pendingPeople } from '../../domain/attendance.ts';
import { evaluate } from '../../domain/evaluate.ts';
import { fmtTime } from '../../domain/util.ts';
import { diffSnapshots } from '../../domain/version.ts';
import type { ManifestAction } from '../../domain/stateMachine.ts';
import type { Action, AppState } from '../store.ts';
import { currentVersion } from '../store.ts';
import { DiffList, FindingList, Gate, STATUS_LABEL } from '../components.tsx';
import { InstructorPicker } from '../InstructorPicker.tsx';

const cx = (...xs: Array<string | false | null | undefined>) => xs.filter(Boolean).join(' ');

type DialogKind = 'confirm' | 'unlock' | 'abstain';

export function P5Version({
  state,
  dispatch,
}: {
  state: AppState;
  dispatch: (a: Action) => void;
}) {
  const snap = state.snapshot;
  const result = useMemo(() => evaluate(snap, { now: state.now }), [snap, state.now]);
  const status = snap.manifest.status;
  const current = currentVersion(state);
  const selected = state.versions.find((v) => v.no === state.selectedVersionNo) ?? current;
  const parent = state.versions.find((v) => v.no === selected.parentNo);
  const diff = useMemo(
    () => (parent ? diffSnapshots(parent.snapshot, selected.snapshot) : []),
    [parent, selected],
  );

  // 页头计数、每一项状态、离港按钮都从这一份清单结果出发
  const checklist = deriveChecklist(snap);
  const doneCount = checklist.filter((c) => c.done).length;
  const missing = checklist.filter((c) => !c.done);
  const manualPending = checklist.filter((c) => !c.auto && !c.done);
  const unchecked = pendingPeople(snap);
  const blocks = result.findings.filter((f) => f.level === 'block');
  const warnings = result.findings.filter((f) => f.level === 'warn');
  const seaConfirmed = !!snap.trip.seaCondition?.confirmedAt;
  const ack = [...state.confirmations].reverse().find((c) => c.versionNo === selected.no);

  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pickerGroup, setPickerGroup] = useState<string | null>(null);

  // R-04 的处置入口：疲劳教练 → 所属分组
  const r04 = warnings.find((f) => f.ruleId === 'R-04');
  const r04Group = r04 ? snap.groups.find((g) => g.instructorId === r04.subject.id) : undefined;

  const close = () => {
    setDialog(null);
    setTargetId(null);
    setDraft('');
  };
  const open = (kind: DialogKind, personId?: string) => {
    setDialog(kind);
    setTargetId(personId ?? null);
    setDraft('');
  };
  const act = (a: ManifestAction) => dispatch({ type: 'transition', action: a });
  const askConfirm = () => {
    if (warnings.length === 0) {
      dispatch({ type: 'transition', action: 'confirm', note: '' });
      return;
    }
    open('confirm');
  };
  const submit = () => {
    if (!dialog) return;
    if (dialog === 'confirm') dispatch({ type: 'transition', action: 'confirm', note: draft.trim() });
    if (dialog === 'unlock') dispatch({ type: 'transition', action: 'unlock', reason: draft.trim() });
    if (dialog === 'abstain' && targetId) {
      dispatch({ type: 'abstain', personId: targetId, reason: draft.trim(), unlockFirst: status === 'locked' });
    }
    close();
  };

  let nextTitle = '';
  let nextText = '';
  let nextAction = '';
  let nextTone = 'info';
  let nextRun = () => {};
  let nextDisabled = false;

  if (blocks.length > 0) {
    nextTone = 'block';
    nextTitle = '还有 ' + blocks.length + ' 条阻断';
    nextText =
      blocks.map((f) => f.ruleId + ' ' + f.subject.label).join('；') +
      '。阻断不可豁免，先改数据再确认。';
    nextAction = '去处理阻断';
    nextRun = () => dispatch({ type: 'nav', screen: 'p3' });
  } else if (status === 'draft') {
    nextTitle = '确认 v' + current.no;
    nextText =
      warnings.length > 0
        ? '有 ' + warnings.length + ' 条警告，确认前需逐条说明并留痕。' +
          (r04Group ? ' R-04 教练疲劳可核实后说明，或直接更换带队教练。' : '')
        : '无阻断、无警告，可以直接确认。确认只改当前版本状态，不升版。';
    nextAction = '确认船单';
    nextRun = askConfirm;
  } else if (status === 'confirmed') {
    nextTitle = '锁定 v' + current.no;
    nextText = '锁定前名单仍可改；锁定后必须解锁并记录原因才能再改。';
    nextAction = '锁定版本';
    nextRun = () => act('lock');
  } else if (status === 'locked') {
    nextTone = missing.length > 0 ? 'warn' : 'ok';
    nextTitle = missing.length > 0 ? '离港清单还差 ' + missing.length + ' 项' : '可以离港';
    nextText =
      missing.length > 0
        ? missing.map((c) => c.label).join('、') + '；补齐后才能离港。'
        : '无阻断、清单完成，离港将绑定 v' + current.no + '。';
    nextAction = missing.length > 0 ? '离港确认（还差 ' + missing.length + ' 项）' : '离港确认';
    nextRun = () => act('depart');
  } else {
    nextTone = 'ok';
    nextTitle = status === 'departed' ? '船单已离港' : '船单已关闭';
    nextText = '离港记录与绑定版本已冻结，历史版本只读。';
    nextAction = '已归档';
    nextDisabled = true;
  }

  return (
    <>
      <div className="page-head">
        <h1>版本审计与离港确认</h1>
        <p>版本只增不改 · 离港绑定当前版本号</p>
        <div className="spacer" />
        <span className={'pill status-' + status}>● {STATUS_LABEL[status]}</span>
        <span className="badge neutral">当前 v{current.no}</span>
      </div>

      <div className={'panel next-step ' + nextTone}>
        <div className="panel-body">
          <div className="spread next-row">
            <div>
              <div className="next-kicker">当前下一步</div>
              <div className="next-title">{nextTitle}</div>
              <div className="next-text">{nextText}</div>
            </div>
            <button className="btn primary next-btn" disabled={nextDisabled} onClick={nextRun}>
              {nextAction}
            </button>
          </div>
          {missing.length > 0 && status === 'locked' && (
            <div className="gap-list">
              <span className="faint">缺口</span>
              {missing.map((c) => (
                <span key={c.id} className="gap">{c.label}</span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid cols-2" style={{ marginTop: 12 }}>
        <div className="panel">
          <div className="panel-head">
            <h2>离港检查清单</h2>
            <span className={cx('badge', missing.length > 0 ? 'warn' : 'ok')}>
              {doneCount}/{checklist.length} 完成
            </span>
          </div>
          <div className="panel-body">
            {missing.length > 0 && (
              <div className="missing-note">
                还差 {missing.length} 项：{missing.map((c) => c.label).join('、')}
              </div>
            )}

            <div className={cx('check', seaConfirmed && 'done')}>
              <span className="box" />
              <span>海况已确认</span>
              {!seaConfirmed ? (
                <button className="btn small" style={{ marginLeft: 'auto' }} onClick={() => dispatch({ type: 'confirm-sea' })}>
                  录入海况
                </button>
              ) : (
                <span className="faint" style={{ marginLeft: 'auto' }}>
                  {snap.trip.seaCondition?.level === 'good' ? '良好' : '一般'} · 人工录入
                </span>
              )}
            </div>

            <div className={cx('check', unchecked.length === 0 && 'done')}>
              <span className="box" />
              <span>人员全部到场或已处置</span>
              <span className="faint" style={{ marginLeft: 'auto' }}>
                {unchecked.length === 0 ? '已清空' : '未处置 ' + unchecked.length + ' 人'}
              </span>
            </div>

            {unchecked.length > 0 && (
              <div className="pending-people">
                {unchecked.map((p) => (
                  <div key={p.id} className="pending-row">
                    <span className="pending-name">{p.name}<span className="faint"> · {p.role}</span></span>
                    <button className="btn small" onClick={() => dispatch({ type: 'check-in', personId: p.id })}>
                      签到
                    </button>
                    <button
                      className="btn small"
                      title={status === 'locked' ? '已锁定：需先解锁并填写原因' : '弃权会生成新版本'}
                      onClick={() => open('abstain', p.id)}
                    >
                      弃权
                    </button>
                  </div>
                ))}
              </div>
            )}

            {checklist
              .filter((c) => c.id !== 'c1' && c.id !== 'c2')
              .map((c) => (
                <div key={c.id} className={cx('check', c.done && 'done')}>
                  <span className="box" />
                  <span>{c.label}</span>
                  {!c.done && <span className="faint" style={{ marginLeft: 'auto' }}>待确认</span>}
                </div>
              ))}

            {manualPending.length > 0 && (
              <button
                className="btn"
                style={{ marginTop: 8 }}
                onClick={() => dispatch({ type: 'complete-checklist' })}
              >
                标记清单完成（{manualPending.length} 项手续）
              </button>
            )}

            <div className="legend-note">
              海况与人员到场由系统状态推导，不能手工勾选；锁定后仍可签到，但弃权属于名单变更，需要先解锁并填写原因。
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h2>状态动作</h2>
            <span className="sub">作用于当前 v{current.no} · 守卫：阻断为 0</span>
          </div>
          <div className="panel-body">
            <Gate
              canProceed={result.canConfirm}
              blockedText={'存在 ' + result.summary.block + ' 条阻断，不能确认也不能离港'}
              passedText={
                status === 'locked' && missing.length > 0
                  ? '无阻断；离港还需补齐 ' + missing.length + ' 项清单'
                  : '无阻断，可以走完确认 → 锁定 → 离港'
              }
            />

            <div className="actions" style={{ borderTop: 0, marginTop: 4 }}>
              <button
                className="btn primary"
                disabled={status !== 'draft' || blocks.length > 0}
                onClick={askConfirm}
              >
                确认
              </button>
              <button className="btn" disabled={status !== 'confirmed'} onClick={() => act('lock')}>
                锁定
              </button>
              <button className="btn" disabled={status !== 'locked'} onClick={() => open('unlock')}>
                解锁变更
              </button>
              <button
                className="btn"
                disabled={status !== 'locked'}
                title={missing.length > 0 ? '点击后由守卫说明还差 ' + missing.length + ' 项' : ''}
                onClick={() => act('depart')}
              >
                离港确认
              </button>
              <button className="btn" disabled={status !== 'departed'} onClick={() => act('close')}>
                关闭
              </button>
            </div>

            {status === 'draft' && warnings.length > 0 && (
              <div className="ack-hint">
                确认前需说明 {warnings.length} 条警告；说明会绑定 v{current.no} 写入审计。
                {r04Group && ' R-04 可在下方「当前校验」点「更换教练」。'}
              </div>
            )}

            <div className="legend-note">
              确认只改变当前版本的状态，不升版；编入、调组、解锁、弃权才生成 v+1。
            </div>

            <div className="panel-head" style={{ borderTop: '1px solid var(--line)', marginTop: 10, paddingLeft: 0, paddingRight: 0 }}>
              <h2>当前校验</h2>
            </div>
            <div className="panel-body tight" style={{ paddingLeft: 0, paddingRight: 0, maxHeight: 150, overflow: 'auto' }}>
              <FindingList
                findings={result.findings}
                compact
                emptyText="8 条规则全部通过"
                actionFor={(f) => {
                  if (f.ruleId !== 'R-04') return null;
                  const group = snap.groups.find((g) => g.instructorId === f.subject.id);
                  if (!group) return null;
                  return { label: '更换教练', onClick: () => setPickerGroup(group.id) };
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="grid split-23" style={{ marginTop: 12 }}>
        <div className="panel">
          <div className="panel-head">
            <h2>版本时间线</h2>
            <span className="sub">{state.versions.length} 版 · 只增不改</span>
          </div>
          <div className="timeline">
            {[...state.versions].reverse().map((v) => {
              const isCurrent = v.no === current.no;
              const blockCount = v.findings.filter((f) => f.level === 'block').length;
              const label = isCurrent ? '当前 · ' + STATUS_LABEL[v.status] : '历史版本';
              const hint = isCurrent
                ? v.status === 'draft'
                  ? '待确认'
                  : '待下一步动作'
                : v.status === 'locked'
                  ? '曾锁定'
                  : v.status === 'confirmed'
                    ? '曾被确认'
                    : blockCount > 0
                      ? '未生效 · 有阻断'
                      : '草稿';
              return (
                <div
                  key={v.no}
                  className={cx('tl-item', v.no === selected.no && 'active')}
                  onClick={() => dispatch({ type: 'select-version', no: v.no })}
                >
                  <div className="tl-rail">
                    <span className={'tl-dot ' + (isCurrent ? 'current-' + v.status : 'history')} />
                  </div>
                  <div className="tl-main">
                    <div className="tl-title">
                      <span>v{v.no}</span>
                      <span className={cx('badge', isCurrent ? 'info' : 'neutral')}>{label}</span>
                      {blockCount > 0 && <span className="badge block">阻断 {blockCount}</span>}
                    </div>
                    <div className="tl-sub">
                      {fmtTime(v.createdAt)} · {hint} · {v.reason}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid" style={{ gap: 12 }}>
          <div className="panel">
            <div className="panel-head">
              <h2>v{selected.no} 版本详情</h2>
              <span className="sub">
                {selected.kind === 'create' ? '首版' : selected.kind === 'rollback' ? '回滚' : '变更'}
              </span>
            </div>
            <div className="panel-body">
              <div className="callout">
                <b>{fmtTime(selected.createdAt)}</b> · {selected.operator} · {selected.reason}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <span className="badge neutral">状态：{STATUS_LABEL[selected.status]}</span>
                <span className="badge block">阻断 {selected.findings.filter((f) => f.level === 'block').length}</span>
                <span className="badge warn">警告 {selected.findings.filter((f) => f.level === 'warn').length}</span>
                <span className="badge info">提示 {selected.findings.filter((f) => f.level === 'info').length}</span>
              </div>
              {ack && (
                <div className="callout ack" style={{ marginTop: 8 }}>
                  <b>确认说明（v{ack.versionNo}）</b> · {fmtTime(ack.at)} · {ack.by}
                  <div className="ack-note">{ack.note}</div>
                  <div className="faint">覆盖 {ack.warnings.length} 条警告：{ack.warnings.join('、')}</div>
                </div>
              )}
              <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
                判定结果随版本一起冻结；状态列只记流转，不改快照。
              </div>
            </div>
            <div className="panel-head" style={{ borderTop: '1px solid var(--line)' }}>
              <h2>与上一版差异</h2>
              <span className="sub">{parent ? 'v' + parent.no + ' → v' + selected.no : '—'}</span>
            </div>
            <div className="panel-body tight" style={{ maxHeight: 190, overflow: 'auto' }}>
              <DiffList entries={diff} />
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>站内通知</h2>
              <span className="sub">{state.notices.length} 条</span>
            </div>
            <div className="panel-body tight" style={{ maxHeight: 170, overflow: 'auto' }}>
              {state.notices.slice(0, 12).map((n) => (
                <div key={n.id} className="notice">
                  <span className="muted mono">{fmtTime(n.at)}</span>
                  <span className="to">{n.to}</span>
                  <span className="txt">{n.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {dialog && (
        <div className="dialog-overlay" onClick={close}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>
              {dialog === 'confirm'
                ? '确认前说明 ' + warnings.length + ' 条警告'
                : dialog === 'unlock'
                  ? '解锁变更需要记录原因'
                  : status === 'locked'
                    ? '已锁定：解锁并登记弃权'
                    : '登记弃权'}
            </h3>
            <p className="faint">
              {dialog === 'confirm'
                ? '说明会与 v' + current.no + ' 绑定写入审计；确认本身不升版。'
                : dialog === 'unlock'
                  ? '解锁会生成新的草稿版本 v' + (current.no + 1) + '，原锁定版本保持只读；完成后需要重新确认与锁定。'
                  : status === 'locked'
                    ? '确认后先授权解锁（生成 v' + (current.no + 1) + '），再登记弃权（再生成一版），同一原因写入两条审计。'
                    : '弃权会移出分组、回收一支气瓶并生成新的草稿版本。'}
            </p>

            {dialog === 'confirm' && (
              <div className="warn-list">
                {warnings.map((f) => (
                  <div key={f.ruleId + f.subject.id} className="warn-row">
                    <b>{f.ruleId}</b>
                    <span>{f.subject.label}</span>
                    <span className="faint">{f.message}</span>
                  </div>
                ))}
              </div>
            )}

            {dialog === 'confirm' && r04Group && (
              <div className="ack-hint">
                R-04 是教练疲劳风险：核实后若仍适合带队，请在下方写明核实依据；若要换人，可直接更换。
                <button
                  className="btn small"
                  style={{ marginLeft: 8 }}
                  onClick={() => {
                    const groupId = r04Group.id;
                    close();
                    setPickerGroup(groupId);
                  }}
                >
                  更换带队教练
                </button>
              </div>
            )}

            <div className="field-label">
              {dialog === 'confirm' ? '核实依据与处置说明（必填）' : '原因（必填）'}
            </div>
            <textarea
              className="reason-input"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                dialog === 'confirm'
                  ? '例如：已电话确认两名迟到潜水员 12:50 前到场；王强上午已带 3 潜，改为岸上支援，由赵磊下水带队。'
                  : '例如：罗琳航班延误，店长确认其不参加本次潜水，解锁后移出名单。'
              }
            />
            <div className="dialog-actions">
              <button className="btn" onClick={close}>取消</button>
              <button className="btn primary" disabled={draft.trim().length < 4} onClick={submit}>
                {dialog === 'confirm'
                  ? '确认并记录说明'
                  : dialog === 'unlock'
                    ? '解锁并生成新版本'
                    : status === 'locked'
                      ? '解锁并登记弃权'
                      : '登记弃权'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pickerGroup && (
        <InstructorPicker
          snap={snap}
          groupId={pickerGroup}
          locked={status === 'locked'}
          dispatch={dispatch}
          onClose={() => setPickerGroup(null)}
        />
      )}
    </>
  );
}
