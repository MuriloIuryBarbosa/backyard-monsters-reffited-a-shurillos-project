import type { Save } from "../../database/models/save.model.js";
import { extractTownHall } from "../../utils/extractTownHall.js";

/** Keep unlock requirements in both yards consistent with the completed Under Hall. */
export const syncUnderHallLevel = (
  mainSave: Pick<Save, "stats">,
  infernoSave: Pick<Save, "buildingdata" | "stats">,
): void => {
  const hall = extractTownHall(infernoSave.buildingdata ?? {});
  const level = hall && (hall.cB ?? 0) <= 0 ? Math.max(1, hall.l || 1) : 0;

  for (const save of [mainSave, infernoSave]) {
    const stats = (save.stats ??= {});
    const other = (stats.other ??= {});
    other.underhalLevel = level;
  }
};
