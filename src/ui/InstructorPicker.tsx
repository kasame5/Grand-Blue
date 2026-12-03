import { useState } from 'react';
import type { Snapshot } from '../domain/types.ts';
import { RATING_LABEL } from '../domain/types.ts';
import type { Action } from './store.ts';

const cx = (...xs: Array<string | false | null | undefined>) => xs.filter(Boolean).join(' ');

/**
 * 更换带队教练。
 *
 * 只列出资质匹配、且没有被其他分组占用的教练；占用、深度不足、缺专长都会给出原因。
 * 没有任何可选项时，页面会提示“调整分组或暂缓该组”，而不是硬塞一个不合格的人。
 */
export function InstructorPicker({
  snap,
  groupId,
  locked,
  dispatch,
  onClose,
}: {
  snap: Snapshot;
  groupId: string;
  locked: boolean;
  dispatch: (a: Action) => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const group = snap.groups.find((g) => g.id === groupId);
  if (!group) return null;

  const current = snap.instructors.find((i) => i.id === group.instructorId);
  const rows = snap.instructors
    .filter((i) => i.id !== group.instructorId)
    .map((i) => {
      const occupied = snap.groups.find((g) => g.id !== group.id && g.instructorId === i.id);
      const depthOk = i.maxSupervisionDepth >= snap.trip.depth;
      const missing = snap.trip.requiredSpecialties.filter((s) => !i.specialties.includes(s));
      const fatigued = i.todayDives.length >= 3;
      const eligible = !occupied && depthOk && missing.length === 0;
      const why = occupied
        ? '已在 ' + occupied.code + ' 带队'
        : !depthOk
          ? '带队上限 ' + i.maxSupervisionDepth + 'm，低于潜点 ' + snap.trip.depth + 'm'
          : missing.length > 0
            ? '缺少专长 ' + missing.join('、')
            : fatigued
              ? '资质匹配、未被占用；有疲劳记录，需店长一并核实'
              : '资质匹配、未被占用';
      return { coach: i, eligible, why, fatigued };
    });

  const eligibleRows = rows.filter((r) => r.eligible);
  const canSubmit = !!selectedId && reason.trim().length >= 4;

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog picker" onClick={(e) => e.stopPropagation()}>
        <h3>更换带队教练 · {group.code}</h3>
        <p className="faint">
          当前带队：{current?.name ?? '未指派'}。只列出资质匹配且未被其他组占用的教练；
          更换会生成新版本并重跑 8 条规则。
          {locked
            ? ' 船单已锁定：确认后会先授权解锁（v+1）并记录原因，再更换教练（v+1）。'
            : ''}
        </p>

        {eligibleRows.length === 0 && (
          <div className="missing-note">
            没有资质匹配且未被占用的替补教练：请先调整分组，或暂缓该组离港。
          </div>
        )}

        <div className="candidate-list">
          {rows.map(({ coach, eligible, why, fatigued }) => (
            <div
              key={coach.id}
              className={cx('candidate', selectedId === coach.id && 'selected', !eligible && 'disabled')}
              onClick={() => {
                if (eligible) setSelectedId(coach.id);
              }}
            >
              <div className="candidate-main">
                <b>{coach.name}</b>
                <span className="faint">
                  {RATING_LABEL[coach.rating]} · ≤{coach.maxSupervisionDepth}m
                </span>
                {fatigued && <span className="badge warn">疲劳</span>}
                {!eligible && <span className="badge neutral">不可选</span>}
              </div>
              <div className="candidate-meta">{why}</div>
            </div>
          ))}
        </div>

        <div className="field-label">更换原因（必填，写入版本与审计）</div>
        <textarea
          className="reason-input"
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="例如：王强上午已带 3 潜、累计水下 135 分钟，核实后确认疲劳，由李海接手海燕号 B 组。"
        />
        <div className="dialog-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button
            className="btn primary"
            disabled={!canSubmit}
            onClick={() => {
              if (!selectedId) return;
              dispatch({
                type: 'assign-instructor',
                groupId: group.id,
                instructorId: selectedId,
                reason: reason.trim(),
                unlockFirst: locked,
              });
              onClose();
            }}
          >
            {locked ? '解锁并更换' : '确认更换'}
          </button>
        </div>
      </div>
    </div>
  );
}
