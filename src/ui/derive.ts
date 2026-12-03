import type { Finding, Group, Snapshot } from '../domain/types.ts';
import { diverById, instructorById } from '../domain/types.ts';
import { vesselOccupancy, vesselOccupancies } from '../domain/occupancy.ts';
import type { VesselOccupancy } from '../domain/occupancy.ts';

/**
 * 界面侧的派生数据。
 *
 * 载员不在这里另算：vesselLoads 只是 domain/occupancy 的别名，
 * 保证 P1、P4 与 R-01 看到的是同一个数字。
 */
export type VesselLoad = VesselOccupancy;

export { occupancyBreakdown, occupancyText } from '../domain/occupancy.ts';

export function vesselLoads(snap: Snapshot): VesselLoad[] {
  return vesselOccupancies(snap);
}

export function vesselLoadOf(snap: Snapshot, vesselId: string): VesselLoad | undefined {
  return vesselLoads(snap).find((l) => l.vessel.id === vesselId);
}

export function groupInfo(snap: Snapshot, group: Group) {
  const coach = instructorById(snap, group.instructorId);
  const divers = group.memberIds.length;
  return {
    divers,
    coach,
    tanks: group.tankIds.length,
    requiredTanks: divers,
    spareTanks: Math.max(0, group.tankIds.length - divers),
    ratio: coach ? divers + ':1' : '—',
  };
}

export function impact(snap: Snapshot, findings: Finding[]) {
  const people = new Set<string>();
  const groups = new Set<string>();
  const vessels = new Set<string>();

  for (const f of findings) {
    if (f.subject.kind === 'group') {
      groups.add(f.subject.id);
      const g = snap.groups.find((x) => x.id === f.subject.id);
      g?.memberIds.forEach((id) => people.add(id));
      if (g?.instructorId) people.add(g.instructorId);
    }
    if (f.subject.kind === 'person') people.add(f.subject.id);
    if (f.subject.kind === 'vessel') vessels.add(f.subject.id);
  }
  return { people: people.size, groups: groups.size, vessels: vessels.size };
}

export function memberName(snap: Snapshot, id: string): string {
  return diverById(snap, id)?.name ?? id;
}

/** 某人在哪个组（用于调组前的影响预览） */
export function groupOfPerson(snap: Snapshot, personId: string): Group | undefined {
  return snap.groups.find((g) => g.memberIds.includes(personId));
}

export function vesselOccupancyOfGroup(snap: Snapshot, group: Group): VesselOccupancy | undefined {
  const vessel = snap.vessels.find((v) => v.id === group.vesselId);
  if (!vessel) return undefined;
  return vesselOccupancy(snap, vessel);
}
