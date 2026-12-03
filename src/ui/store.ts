import { NEW_DIVER, buildBaseSnapshot } from '../data/seed.ts';
import { evaluate } from '../domain/evaluate.ts';
import {
  addMember,
  assignInstructor,
  checkIn,
  completeChecklist,
  confirmSeaCondition,
  markAbsent,
  moveMember,
  setStatus,
} from '../domain/mutations.ts';
import { attempt, type ManifestAction } from '../domain/stateMachine.ts';
import type { Finding, ManifestStatus, Snapshot } from '../domain/types.ts';
import type { ManifestVersion, VersionKind } from '../domain/version.ts';

export type ScreenId = 'p1' | 'p2' | 'p3' | 'p4' | 'p5';

export interface Notice {
  id: string;
  at: string;
  to: string;
  text: string;
}

export interface EventItem {
  id: string;
  at: string;
  actor: string;
  text: string;
  tone: 'block' | 'warn' | 'info' | 'ok';
}

/**
 * 确认时的警告说明。
 *
 * 报告表 8-3 / 表 2-2 的口径：警告可放行，但必须说明并留痕。
 * 说明不写回版本快照（版本只读），而是与版本号绑定，随审计一起展示。
 */
export interface ConfirmationRecord {
  versionNo: number;
  at: string;
  by: string;
  note: string;
  warnings: string[];
}

export interface AppState {
  screen: ScreenId;
  now: string;
  snapshot: Snapshot;
  versions: ManifestVersion[];
  notices: Notice[];
  events: EventItem[];
  confirmations: ConfirmationRecord[];
  selectedDiverId: string | null;
  selectedVersionNo: number;
  toast: string | null;
}

const BASE_MS = Date.parse('2026-11-08T12:35:00+08:00');

function timeAt(offsetMinutes: number): string {
  return new Date(BASE_MS + offsetMinutes * 60_000).toISOString();
}

/**
 * 演示时钟只前进，不回拨。
 *
 * 旧实现按“版本号 × 2 分钟”算时间，锁定后录海况会把 12:43 倒回 12:42。
 * 现在每次动作都在当前时刻之后 +N 分钟，事件流与时间线因此始终单调。
 */
function later(now: string, minutes: number): string {
  const base = Math.max(Date.parse(now), BASE_MS);
  return new Date(base + minutes * 60_000).toISOString();
}

let seq = 0;
const uid = (p: string) => p + '-' + (seq += 1);

function welcomeNotices(now: string): Notice[] {
  return [
    { id: uid('n'), at: now, to: '店长', text: '船单 MO-20261108-01 v1 已确认，13 名潜水员 / 4 名教练已编组' },
    { id: uid('n'), at: now, to: '全员', text: '2026-11-08 13:00 断崖礁出海，12:30 集合，请提前到场' },
  ];
}

function seedVersion(snap: Snapshot, findings: Finding[], now: string): ManifestVersion {
  return {
    no: 1,
    kind: 'create',
    statusAtCreation: 'confirmed',
    status: 'confirmed',
    reason: '初始编排',
    operator: '店长',
    createdAt: now,
    snapshot: snap,
    findings,
    parentNo: null,
  };
}

function countsOf(findings: Finding[]) {
  return {
    block: findings.filter((f) => f.level === 'block').length,
    warn: findings.filter((f) => f.level === 'warn').length,
    info: findings.filter((f) => f.level === 'info').length,
  };
}

export function initialState(): AppState {
  const now = timeAt(0);
  const snap = buildBaseSnapshot('confirmed', 1);
  const findings = evaluate(snap, { now }).findings;
  const c = countsOf(findings);
  return {
    screen: 'p1',
    now,
    snapshot: snap,
    versions: [seedVersion(snap, findings, now)],
    notices: welcomeNotices(now),
    events: [
      { id: uid('e'), at: now, actor: '店长', text: '船单 v1 已确认', tone: 'ok' },
      {
        id: uid('e'),
        at: now,
        actor: '系统',
        text: '完成 8 条规则校验：阻断 ' + c.block + '，警告 ' + c.warn + '，提示 ' + c.info,
        tone: c.block > 0 ? 'block' : 'info',
      },
    ],
    confirmations: [],
    selectedDiverId: null,
    selectedVersionNo: 1,
    toast: null,
  };
}

// ---------------------------------------------------------------- reducer

export type Action =
  | { type: 'nav'; screen: ScreenId }
  | { type: 'select-diver'; diverId: string | null }
  | { type: 'select-version'; no: number }
  | { type: 'add-diver' }
  | { type: 'move-diver'; diverId: string; toGroupId: string }
  | { type: 'check-in'; personId: string }
  | {
      type: 'assign-instructor';
      groupId: string;
      instructorId: string;
      reason: string;
      unlockFirst: boolean;
    }
  | { type: 'abstain'; personId: string; reason: string; unlockFirst: boolean }
  | { type: 'confirm-sea' }
  | { type: 'complete-checklist' }
  | { type: 'transition'; action: ManifestAction; reason?: string; note?: string }
  | { type: 'dismiss-toast' };

function currentNo(state: AppState): number {
  return state.versions.length;
}

function pushEvent(state: AppState, at: string, item: Omit<EventItem, 'id' | 'at'>): EventItem[] {
  return [{ id: uid('e'), at, ...item }, ...state.events];
}

/** 提交一个新版本（实质变更都会走到这里） */
function commit(
  state: AppState,
  mutate: (s: Snapshot) => Snapshot,
  kind: VersionKind,
  reason: string,
  notices: Array<{ to: string; text: string }>,
  event: Omit<EventItem, 'id' | 'at'>,
): AppState {
  const no = state.versions.length + 1;
  const at = later(state.now, 2);
  const next = setStatus(mutate(state.snapshot), 'draft', no);
  const findings = evaluate(next, { now: at }).findings;
  const c = countsOf(findings);

  const version: ManifestVersion = {
    no,
    kind,
    statusAtCreation: 'draft',
    status: 'draft',
    reason,
    operator: '店长',
    createdAt: at,
    snapshot: next,
    findings,
    parentNo: no - 1,
  };

  return {
    ...state,
    now: at,
    snapshot: next,
    versions: [...state.versions, version],
    selectedVersionNo: no,
    notices: [
      ...notices.map((n) => ({ id: uid('n'), at, ...n })),
      ...state.notices,
    ],
    events: [
      { id: uid('e'), at, ...event },
      {
        id: uid('e'),
        at,
        actor: '系统',
        text: 'v' + no + ' 校验完成：阻断 ' + c.block + '，警告 ' + c.warn + '，提示 ' + c.info,
        tone: c.block > 0 ? 'block' : 'ok',
      },
      ...state.events,
    ],
  };
}

/** 拒绝动作：不改快照、不推进时钟，只留一条审计 */
function reject(state: AppState, message: string): AppState {
  return {
    ...state,
    toast: message,
    events: pushEvent(state, state.now, { actor: '系统', text: '拒绝：' + message, tone: 'block' }),
  };
}

function headVersion(state: AppState): ManifestVersion {
  return state.versions[state.versions.length - 1]!;
}

function withHeadStatus(state: AppState, status: ManifestStatus): ManifestVersion[] {
  return state.versions.map((v) => (v.no === currentNo(state) ? { ...v, status } : v));
}

function personName(snap: Snapshot, personId: string): string {
  const diver = snap.divers.find((d) => d.id === personId);
  if (diver) return diver.name;
  const instructor = snap.instructors.find((i) => i.id === personId);
  return instructor ? instructor.name : personId;
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'nav':
      return { ...state, screen: action.screen, toast: null };

    case 'select-diver':
      return { ...state, selectedDiverId: action.diverId };

    case 'select-version':
      return { ...state, selectedVersionNo: action.no };

    case 'dismiss-toast':
      return { ...state, toast: null };

    case 'add-diver': {
      if (state.snapshot.divers.some((d) => d.id === NEW_DIVER.id)) {
        return { ...state, toast: '李明已经在船单里了' };
      }
      if (state.snapshot.manifest.status !== 'draft' && state.snapshot.manifest.status !== 'confirmed') {
        return reject(state, '船单已锁定：请先在 P5 解锁变更新增人员');
      }
      return commit(
        state,
        (s) => addMember(s, 'g-b', NEW_DIVER),
        'change',
        '临时新增潜水员 李明（AOW/深潜）→ 海燕号 B 组',
        [
          { to: '王强（教练）', text: 'B 组新增 1 名潜水员：李明（AOW / 深潜），当前 5 人' },
          { to: '李明（潜水员）', text: '您已被编入 2026-11-08 13:00 断崖礁 海燕号 B 组' },
        ],
        { actor: '前台', text: '新增潜水员 李明 → 海燕号 B 组', tone: 'info' },
      );
    }

    case 'move-diver': {
      const moveStatus = state.snapshot.manifest.status;
      if (moveStatus === 'locked') {
        return reject(state, '已锁定：调组属于名单变更，请先在 P5 解锁并填写原因');
      }
      if (moveStatus === 'departed' || moveStatus === 'closed') {
        return reject(state, '船单已离港/关闭，不能再改名单');
      }
      const from = state.snapshot.groups.find((g) => g.memberIds.includes(action.diverId));
      if (!from || from.id === action.toGroupId) return state;
      const diverted = state.snapshot.divers.find((d) => d.id === action.diverId);
      const to = state.snapshot.groups.find((g) => g.id === action.toGroupId);
      return commit(
        state,
        (s) => moveMember(s, from.id, action.toGroupId, action.diverId),
        'change',
        (diverted?.name ?? '人员') + ' 由 ' + from.code + ' 调至 ' + (to?.code ?? ''),
        [
          { to: (diverted?.name ?? '人员') + '（潜水员）', text: '分组调整：' + from.code + ' → ' + (to?.code ?? '') },
          { to: '相关教练', text: '名单变更：' + (diverted?.name ?? '') + ' 移出 ' + from.code },
        ],
        {
          actor: '店长',
          text: (diverted?.name ?? '人员') + ' 由 ' + from.code + ' 调至 ' + (to?.code ?? ''),
          tone: 'info',
        },
      );
    }

    case 'assign-instructor': {
      const reason = action.reason.trim();
      if (reason.length < 4) {
        return { ...state, toast: '更换带队教练必须填写原因（至少 4 个字）' };
      }

      const group = state.snapshot.groups.find((g) => g.id === action.groupId);
      const nextCoach = state.snapshot.instructors.find((i) => i.id === action.instructorId);
      if (!group || !nextCoach) return reject(state, '分组或教练不存在');

      const status = state.snapshot.manifest.status;
      if (status === 'departed' || status === 'closed') {
        return reject(state, '船单已离港/关闭，不能再更换带队教练');
      }
      if (group.instructorId === nextCoach.id) {
        return reject(state, nextCoach.name + ' 已经在 ' + group.code + ' 带队');
      }

      const occupied = state.snapshot.groups.find(
        (g) => g.id !== group.id && g.instructorId === nextCoach.id,
      );
      if (occupied) {
        return reject(state, nextCoach.name + ' 已在 ' + occupied.code + ' 带队，不能同时接手');
      }
      if (nextCoach.maxSupervisionDepth < state.snapshot.trip.depth) {
        return reject(
          state,
          nextCoach.name + ' 带队上限 ' + nextCoach.maxSupervisionDepth + 'm，低于潜点 ' + state.snapshot.trip.depth + 'm',
        );
      }
      const missing = state.snapshot.trip.requiredSpecialties.filter(
        (s) => !nextCoach.specialties.includes(s),
      );
      if (missing.length > 0) {
        return reject(state, nextCoach.name + ' 缺少本次潜点要求的专长：' + missing.join('、'));
      }

      let s = state;
      if (status === 'locked') {
        if (!action.unlockFirst) {
          return reject(state, '已锁定：更换带队教练属于名单变更，必须先解锁并记录原因');
        }
        s = commit(
          s,
          (x) => x,
          'change',
          '授权解锁（更换带队教练）：' + reason,
          [{ to: '全员', text: '船单已授权解锁，将更换带队教练；解锁原因：' + reason }],
          { actor: '店长', text: '授权解锁 v' + currentNo(state) + ' → 新草稿，原因：' + reason, tone: 'warn' },
        );
      }

      const oldCoach = s.snapshot.instructors.find((i) => i.id === group.instructorId);
      const fromName = oldCoach?.name ?? '未指派';
      const notices: Array<{ to: string; text: string }> = [
        {
          to: nextCoach.name + '（教练）',
          text: '您已接手 ' + group.code + ' 带队，请核对组员、气瓶与签到情况',
        },
        {
          to: group.code + ' 组员',
          text: '带队教练由 ' + fromName + ' 换为 ' + nextCoach.name,
        },
      ];
      if (oldCoach) {
        notices.push({
          to: oldCoach.name + '（教练）',
          text: group.code + ' 带队已由 ' + nextCoach.name + ' 接替，请完成交接并转岸上支援',
        });
      }

      const done = commit(
        s,
        (x) => assignInstructor(x, group.id, nextCoach.id),
        'change',
        group.code + ' 带队教练 ' + fromName + ' → ' + nextCoach.name + '：' + reason,
        notices,
        {
          actor: '店长',
          text:
            group.code + ' 带队教练 ' + fromName + ' → ' + nextCoach.name + '（原因：' + reason + '）',
          tone: 'warn',
        },
      );
      return { ...done, toast: group.code + ' 带队教练已更换为 ' + nextCoach.name };
    }

    case 'check-in': {
      if (state.snapshot.manifest.status === 'departed' || state.snapshot.manifest.status === 'closed') {
        return reject(state, '船单已离港，签到记录已冻结');
      }
      const person = personName(state.snapshot, action.personId);
      const at = later(state.now, 1);
      const next = checkIn(state.snapshot, action.personId, at);
      return {
        ...state,
        now: at,
        snapshot: next,
        events: pushEvent(state, at, { actor: '系统', text: person + ' 已签到（锁定后签到仍可执行）', tone: 'ok' }),
      };
    }

    case 'abstain': {
      const reason = action.reason.trim();
      if (reason.length < 4) {
        return { ...state, toast: '弃权必须填写原因（至少 4 个字），便于事后追溯' };
      }
      const status = state.snapshot.manifest.status;
      if (status === 'departed' || status === 'closed') {
        return reject(state, '船单已离港/关闭，不能再改名单');
      }
      const name = personName(state.snapshot, action.personId);
      let s = state;

      if (status === 'locked') {
        if (!action.unlockFirst) {
          return reject(state, '已锁定：弃权属于名单变更，必须先解锁并记录原因');
        }
        s = commit(
          s,
          (x) => x,
          'change',
          '授权解锁（未离港）：' + reason,
          [{ to: '全员', text: '船单已授权解锁，将生成新草稿版本；锁定解除原因：' + reason }],
          { actor: '店长', text: '授权解锁 v' + currentNo(state) + ' → 新草稿，原因：' + reason, tone: 'warn' },
        );
      }

      return commit(
        s,
        (x) => markAbsent(x, action.personId),
        'change',
        name + ' 未到场弃权：' + reason,
        [
          { to: name + '（潜水员）', text: '已按未到场处理，从本次船单移出；原因：' + reason },
          { to: '相关教练', text: '名单变更：' + name + ' 弃权移出，请重新核对配比与气瓶' },
        ],
        { actor: '店长', text: name + ' 标记弃权，移出分组并回收气瓶；原因：' + reason, tone: 'warn' },
      );
    }

    case 'confirm-sea': {
      const status = state.snapshot.manifest.status;
      if (status === 'departed' || status === 'closed') {
        return reject(state, '船单已离港，海况已随版本冻结');
      }
      const at = later(state.now, 1);
      return {
        ...state,
        now: at,
        snapshot: confirmSeaCondition(state.snapshot, 'good', at, '店长'),
        events: pushEvent(state, at, { actor: '店长', text: '海况确认：良好（人工录入）', tone: 'ok' }),
      };
    }

    case 'complete-checklist': {
      const status = state.snapshot.manifest.status;
      if (status === 'departed' || status === 'closed') {
        return reject(state, '船单已离港，清单已冻结');
      }
      const at = later(state.now, 1);
      return {
        ...state,
        now: at,
        snapshot: completeChecklist(state.snapshot),
        events: pushEvent(state, at, { actor: '店长', text: '离港清单中的 3 项手续已确认完成', tone: 'ok' }),
      };
    }

    case 'transition': {
      const at = later(state.now, 1);
      const res = attempt(action.action, state.snapshot, { now: at });
      if (!res.ok) return reject(state, res.message);

      if (action.action === 'unlock') {
        const reason = (action.reason ?? '').trim();
        if (reason.length < 4) {
          return { ...state, toast: '解锁必须填写原因（谁授权、为什么），至少 4 个字' };
        }
        return commit(
          state,
          (s) => s,
          'change',
          '授权解锁（未离港）：' + reason,
          [{ to: '全员', text: '船单已授权解锁，将生成新草稿版本；锁定解除原因：' + reason }],
          { actor: '店长', text: '授权解锁 v' + headVersion(state).no + ' → 草稿，原因：' + reason, tone: 'warn' },
        );
      }

      const evaluated = evaluate(state.snapshot, { now: at });
      const warnings = evaluated.findings.filter((f) => f.level === 'warn');
      const note = (action.note ?? '').trim();

      if (action.action === 'confirm' && warnings.length > 0 && note.length < 4) {
        return reject(
          state,
          '有 ' + warnings.length + ' 条警告，确认前必须填写处置说明（至少 4 个字）',
        );
      }

      const next = setStatus(state.snapshot, res.to, state.snapshot.manifest.versionNo);
      const extra: Notice[] = [];
      if (action.action === 'confirm') {
        extra.push({ id: uid('n'), at, to: '全员', text: '船单已确认，名单与分组以此版为准' });
        if (note.length > 0) {
          extra.push({
            id: uid('n'),
            at,
            to: '店长/相关教练',
            text: warnings.length + ' 条警告已说明：' + note,
          });
        }
      }
      if (action.action === 'lock') {
        extra.push({ id: uid('n'), at, to: '全员', text: '船单已锁定，不再接受临时变更' });
      }
      if (action.action === 'depart') {
        extra.push({ id: uid('n'), at, to: '全员', text: '已确认离港，绑定版本 v' + next.manifest.versionNo });
      }

      const confirmations: ConfirmationRecord[] =
        action.action === 'confirm' && warnings.length > 0
          ? [
              ...state.confirmations,
              {
                versionNo: next.manifest.versionNo,
                at,
                by: '店长',
                note,
                warnings: warnings.map((f) => f.ruleId + ' ' + f.subject.label),
              },
            ]
          : state.confirmations;

      const toast =
        action.action === 'confirm'
          ? warnings.length > 0
            ? 'v' + next.manifest.versionNo + ' 已确认（' + warnings.length + ' 条警告已说明）'
            : 'v' + next.manifest.versionNo + ' 已确认'
          : action.action === 'lock'
            ? 'v' + next.manifest.versionNo + ' 已锁定，名单只读'
            : action.action === 'depart'
              ? '已离港，绑定 v' + next.manifest.versionNo
              : null;

      return {
        ...state,
        now: at,
        snapshot: next,
        versions: withHeadStatus(state, res.to),
        notices: [...extra, ...state.notices],
        confirmations,
        toast,
        events: pushEvent(state, at, {
          actor: '店长',
          text: res.message + (action.action === 'confirm' && note.length > 0 ? '（警告说明：' + note + '）' : ''),
          tone: action.action === 'depart' ? 'ok' : 'info',
        }),
      };
    }

    default:
      return state;
  }
}

// ---------------------------------------------------------------- 派生

export function currentVersion(state: AppState): ManifestVersion {
  return state.versions[state.versions.length - 1]!;
}

export { timeAt };
