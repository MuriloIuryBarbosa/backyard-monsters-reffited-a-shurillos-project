import { calendarControl, EVENTS, type CalendarControls } from "../../../config/EventCalendarConfig.js";
import { GameEvent } from "../../../enums/GameEvent.js";
import { Invasion } from "../../../enums/Invasion.js";
import { getActiveInvasion } from "../wmi/getActiveInvasion.js";
import { getActiveEvents, getScheduledEvent } from "./eventCalendar.js";

const names: Record<GameEvent, string> = {
  [GameEvent.WMI1]: "Invasão de Monstros Selvagens I",
  [GameEvent.WMI2]: "Invasão de Monstros Selvagens II",
  [GameEvent.CREATURE_CARNAGE]: "Carnificina de Criaturas",
  [GameEvent.MONSTER_BLITZKRIEG]: "Blitzkrieg Monstro",
  [GameEvent.BRUKKARG_WAR]: "Guerra de Brukkarg",
  [GameEvent.MONSTER_MADNESS]: "Monstro Enlouquecido (Monster Madness)",
  [GameEvent.HELL_RAISERS]: "Criadores Infernais (Hell Raisers)",
  [GameEvent.KING_OF_THE_HILL]: "Rei da Colina (evento clássico)",
  [GameEvent.HALLOWEEN]: "Halloween",
};

export const moderationCalendar = (controls: CalendarControls, now: number) => {
  const active = getActiveEvents(now, controls);
  const activeInvasion = getActiveInvasion(controls, now);
  return (Object.keys(names) as GameEvent[]).map(event => {
    const control = calendarControl(event, controls);
    const definition = EVENTS[event];
    const round = active.find(item => item.event === event) ?? getScheduledEvent(event, now, controls);
    const recurrence = definition.weekly ? "weekly" : event === GameEvent.HALLOWEEN ? "annual" :
      event === GameEvent.KING_OF_THE_HILL ? "manual" : "calendar";
    let state = "scheduled";
    if (!control.enabled) state = "disabled";
    else if (!round) state = "waiting";
    else if (now >= round.end) state = active.some(item => item.event === event) ? "closing" : "ended";
    else if (now >= round.start) state = "active";
    else if (now >= round.countdown) state = "countdown";
    const invasion = event === GameEvent.WMI1 ? Invasion.WMI1 : event === GameEvent.WMI2 ? Invasion.WMI2 : null;
    if (invasion && invasion !== activeInvasion && (state === "active" || state === "countdown")) state = "blocked";

    const detail = event === GameEvent.HELL_RAISERS
      ? "A pontuação e as recompensas deste evento ainda precisam de implementação no jogo."
      : event === GameEvent.KING_OF_THE_HILL ? "A edição clássica depende da Caçada ao Krallen habilitada." : null;
    return { event, name: names[event], ...control, recurrence, state, detail,
      runDays: definition.runDays, start: round?.start ?? null, end: round?.end ?? null };
  });
};
