/**
 * 载员计算的唯一口径。
 *
 * 规则 R-01、P1 工作台与 P4 调配看板都必须走这里：
 * 只要有一处自己数人头，就会出现"左侧 9 潜 + 船员 1 / 核定 11"
 * 与"右侧 12/11 超载"同时出现在同一屏的情况。
 *
 * 口径：在船人数 = 该船分组内的潜水员 + 该船分组的带队教练（去重）+ 船员。
 * 教练按人去重：一名教练带同船两个组，仍然只占一个座位。
 */
import type { Snapshot, Vessel } from './types.ts';
import { groupsOfVessel } from './types.ts';

export interface VesselOccupancy {
  vessel: Vessel;
  divers: number;
  instructors: number;
  crew: number;
  total: number;
  reserved: number;
  /** 核定载客（已扣除预留座位） */
  capacity: number;
  over: boolean;
  overBy: number;
  /** 还能再上几人（负数即超载数） */
  free: number;
}

export function vesselOccupancy(
  snap: Snapshot,
  vessel: Vessel,
  reservedSeats = 0,
): VesselOccupancy {
  const groups = groupsOfVessel(snap, vessel.id);
  const divers = groups.reduce((n, g) => n + g.memberIds.length, 0);
  const instructors = new Set(
    groups.map((g) => g.instructorId).filter((x): x is string => !!x),
  ).size;
  const crew = vessel.crewCount;
  const total = divers + instructors + crew;
  const capacity = vessel.capacity - reservedSeats;

  return {
    vessel,
    divers,
    instructors,
    crew,
    total,
    reserved: reservedSeats,
    capacity,
    over: total > capacity,
    overBy: Math.max(0, total - capacity),
    free: capacity - total,
  };
}

export function vesselOccupancies(snap: Snapshot, reservedSeats = 0): VesselOccupancy[] {
  return snap.vessels.map((v) => vesselOccupancy(snap, v, reservedSeats));
}

/** 12/11 · 超载 1 人 */
export function occupancyText(occ: VesselOccupancy): string {
  return occ.total + '/' + occ.capacity + (occ.over ? ' · 超载 ' + occ.overBy + ' 人' : '');
}

/** 潜水员 9 + 教练 2 + 船员 1 = 12 人 */
export function occupancyBreakdown(occ: VesselOccupancy): string {
  return (
    '潜水员 ' + occ.divers + ' + 教练 ' + occ.instructors +
    ' + 船员 ' + occ.crew + ' = ' + occ.total + ' 人'
  );
}
