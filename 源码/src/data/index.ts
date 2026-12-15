import type { SemesterDef, GameData } from '../shared/gameTypes';
import plansJson from './plans.json';
import eventsJson from './events.json';
import eventsLaterJson from './events-later.json';
import fillerJson from './filler-event.json';
import coursesJson from './courses.json';
import charactersJson from './characters.json';
import scenesJson from './scenes.json';
import semestersJson from './semesters.json';
import windowsJson from './windows.json';
import ledgersJson from './ledgers.json';
import endingsJson from './endings.json';
import holidaysJson from './holidays.json';
import checkpointsJson from './checkpoints.json';
import experiencesJson from './experiences.json';
import relationsJson from './relations.json';
import itemsJson from './items.json';
import calendarJson from './calendar.json';
import configJson from './config.json';
import { nodes } from './nodes';

/** 所有剧情与数值都来自 src/data/*.json，代码里不再硬编码内容。 */
export const gameData: GameData = {
  plans: plansJson as unknown as GameData['plans'],
  events: [...(eventsJson as unknown as GameData['events']), ...(eventsLaterJson as unknown as GameData['events'])],
  fillerEvent: fillerJson as unknown as GameData['events'][number],
  courses: coursesJson as unknown as GameData['courses'],
  characters: charactersJson as unknown as GameData['characters'],
  scenes: scenesJson as unknown as GameData['scenes'],
  semesters: semestersJson as unknown as GameData['semesters'],
  windows: windowsJson as unknown as GameData['windows'],
  ledgers: ledgersJson as unknown as GameData['ledgers'],
  endings: endingsJson as unknown as GameData['endings'],
  holidays: holidaysJson as unknown as GameData['holidays'],
  checkpoints: checkpointsJson as unknown as GameData['checkpoints'],
  experiences: experiencesJson as unknown as GameData['experiences'],
  relations: relationsJson as unknown as GameData['relations'],
  items: itemsJson as unknown as GameData['items'],
  annualNodes: calendarJson as unknown as GameData['annualNodes'],
  nodes,
  config: configJson as unknown as GameData['config']
};

export function findEvent(data: GameData, id: string | null): GameData['events'][number] | null {
  if (!id) return null;
  if (id === data.fillerEvent.id) return data.fillerEvent;
  return data.events.find((e) => e.id === id) ?? null;
}

export function characterName(data: GameData, id: string): string {
  return data.characters.find((c) => c.id === id)?.name ?? id;
}

export function semesterAt(data: GameData, index: number): SemesterDef {
  const safe = Math.max(0, Math.min(data.semesters.length - 1, Math.round(index)));
  return data.semesters.find((s) => s.index === safe) ?? data.semesters[0];
}

export function findSemester(data: GameData, id: string): SemesterDef | null {
  return data.semesters.find((s) => s.id === id) ?? null;
}

export function findWindow(data: GameData, id: string | null): GameData['windows'][number] | null {
  if (!id) return null;
  return data.windows.find((w) => w.id === id) ?? null;
}

export function findCheckpoint(data: GameData, id: string | null): GameData['checkpoints'][number] | null {
  if (!id) return null;
  return data.checkpoints.find((c) => c.id === id) ?? null;
}

export function holidayAfter(data: GameData, semesterId: string): GameData['holidays'][number] | null {
  return data.holidays.find((h) => h.afterSemesterId === semesterId) ?? null;
}

export function findEnding(data: GameData, id: string | null): GameData['endings'][number] | null {
  if (!id) return null;
  return data.endings.find((e) => e.id === id) ?? null;
}
