export const GRAPHICS_PROFILES = {
  balanced: { pixelBudget: 1_200_000, pixelRatioLimit: 1, stageQuality: "high" },
  performance: { pixelBudget: 650_000, pixelRatioLimit: 1, stageQuality: "medium" },
  sharp: { pixelBudget: Infinity, pixelRatioLimit: Infinity, stageQuality: "best" },
};

export function stageLayout(width, height, devicePixelRatio, profile) {
  if (!width || !height) return;

  const density = Math.min(devicePixelRatio || 1, profile.pixelRatioLimit);
  // Browser zoom below 100% still needs a larger logical stage to keep its controls legible.
  const gameScale = Math.min(2, Math.max(1, 1 / density));
  const availableWidth = Math.min(width, Math.round(1440 * gameScale));
  const availableHeight = Math.min(height, Math.round(1080 * gameScale));
  const physicalPixels = availableWidth * availableHeight * density ** 2;
  const renderScale = Math.max(1, Math.sqrt(physicalPixels / profile.pixelBudget));

  // Clamp the two dimensions separately so a narrow screen does not inflate the other dimension.
  const stageWidth = Math.max(Math.ceil(760 * gameScale), Math.round(availableWidth / renderScale));
  const stageHeight = Math.max(Math.ceil(600 * gameScale), Math.round(availableHeight / renderScale));
  const displayScale = Math.min(availableWidth / stageWidth, availableHeight / stageHeight);

  return { stageWidth, stageHeight, gameScale, displayScale };
}
