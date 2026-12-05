const PROJECT_X = 0.76;
const PROJECT_Y = 0.42;
const project = (x, y) => [(x - y) * PROJECT_X, (x + y) * PROJECT_Y];

const silhouettes = {
  center: { size: 130, height: 58, top: "#b8925c", front: "#7e573a", side: "#4b382f" },
  resource: { size: 70, height: 24, top: "#70a88e", front: "#456c62", side: "#314747" },
  defense: { size: 70, height: 44, top: "#9eacb0", front: "#5b6c79", side: "#3a4558" },
  storage: { size: 80, height: 30, top: "#b5a586", front: "#76684a", side: "#524935" },
  wall: { size: 20, height: 15, top: "#ada485", front: "#69614d", side: "#4e4a3f" },
  other: { size: 90, height: 31, top: "#8d9e82", front: "#586d5e", side: "#3e534c" },
};

const drawingType = (type) => {
  if (type === 14 || type === 112) return "center";
  if (type >= 1 && type <= 4) return "resource";
  if ([20, 21, 23, 25, 115, 118].includes(type)) return "defense";
  if (type === 6) return "storage";
  if (type === 17 || type === 18) return "wall";
  return "other";
};

function polygon(ctx, points, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function wallShape(ctx, x, y, size, elevation, colors, base = 0) {
  const dx = size * PROJECT_X;
  const dy = size * PROJECT_Y;
  const floor = y - base;
  const roof = floor - elevation;
  polygon(ctx, [[x - dx, floor + dy], [x, floor + 2 * dy], [x, roof + 2 * dy], [x - dx, roof + dy]], colors.front);
  polygon(ctx, [[x + dx, floor + dy], [x, floor + 2 * dy], [x, roof + 2 * dy], [x + dx, roof + dy]], colors.side);
  polygon(ctx, [[x, roof], [x + dx, roof + dy], [x, roof + 2 * dy], [x - dx, roof + dy]], colors.top);
}

function drawBuilding(ctx, item, selected, eligible) {
  const { x, y, design, kind, building } = item;
  const { size, height } = design;
  const dx = size * PROJECT_X;
  const dy = size * PROJECT_Y;
  polygon(ctx, [[x, y + 5], [x + dx + 8, y + dy + 5], [x, y + 2 * dy + 10], [x - dx - 8, y + dy + 5]],
    "#101d218a", selected ? "#9ff7e1" : eligible ? "#54b981" : undefined);
  wallShape(ctx, x, y, size, height, design);
  if (kind === "center") {
    wallShape(ctx, x, y + dy * 0.43, size * 0.57, 23, design, height);
    wallShape(ctx, x, y + dy * 0.71, size * 0.29, 13, silhouettes.defense, height + 23);
  } else if (kind === "defense") {
    wallShape(ctx, x, y + dy * 0.26, size * 0.74, 14, silhouettes.storage, height);
    ctx.fillStyle = "#68d0bb";
    ctx.fillRect(x - 5, y + dy - height - 17, 10, 4);
  } else if (kind === "resource") {
    wallShape(ctx, x, y + dy * 0.32, size * 0.42, 13, silhouettes.storage, height);
    ctx.fillStyle = ["#d4ac71", "#becbdd", "#e79aae", "#97d88a"][building.type - 1];
    ctx.fillRect(x - 7, y + dy - height + 7, 14, 4);
  }
  if (building.damaged || building.underWork) {
    ctx.fillStyle = building.damaged ? "#ef9875" : "#e6c477";
    ctx.fillRect(x - 8, y - height - 4, 16, 4);
  }
}

function drawTerrain(ctx, bounds) {
  const { left, right, top, bottom } = bounds;
  const points = [project(left, top), project(right, top), project(right, bottom), project(left, bottom)];
  ctx.save();
  ctx.translate(0, 15);
  polygon(ctx, points, "#243d3c", "#2f4c48");
  ctx.restore();
  polygon(ctx, points, "#45655a", "#608479");
  ctx.beginPath();
  for (let x = Math.ceil(left / 50) * 50; x < right; x += 50) {
    ctx.moveTo(...project(x, top));
    ctx.lineTo(...project(x, bottom));
  }
  for (let y = Math.ceil(top / 50) * 50; y < bottom; y += 50) {
    ctx.moveTo(...project(left, y));
    ctx.lineTo(...project(right, y));
  }
  ctx.strokeStyle = "#74a39430";
  ctx.stroke();
}

export function createYardScene(canvas, select, signal) {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("O navegador não disponibilizou a área de desenho.");
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let frame;
  let bounds;
  let view = { x: 0, y: 0, zoom: 1 };
  let items = [];
  let selected;
  let eligible = new Set();
  let pointer;
  let centered = true;

  function draw() {
    frame = undefined;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = "#152326";
    ctx.fillRect(0, 0, width, height);
    ctx.translate(width / 2 + view.x, height / 2 + view.y);
    ctx.scale(view.zoom, view.zoom);
    if (!bounds) return;
    ctx.lineWidth = 1 / view.zoom;
    drawTerrain(ctx, bounds);
    const left = -width / 2 - view.x;
    const top = -height / 2 - view.y;
    for (const item of items) {
      const screenX = item.x * view.zoom;
      const screenY = item.y * view.zoom;
      const radius = item.design.size * view.zoom;
      if (screenX + radius < left || screenX - radius > left + width ||
          screenY + radius < top || screenY - radius > top + height) continue;
      const id = item.building.id;
      drawBuilding(ctx, item, id === selected, eligible.has(id));
    }
  }

  function invalidate() {
    if (frame === undefined) frame = requestAnimationFrame(draw);
  }

  function center() {
    if (!bounds) return;
    const { left, right, top, bottom } = bounds;
    const [x, y] = project((left + right) / 2, (top + bottom) / 2);
    const span = right - left + bottom - top;
    const zoom = Math.max(0.12, Math.min(1.5, (width - 30) / (span * PROJECT_X), (height - 45) / (span * PROJECT_Y)));
    view = { x: -x * zoom, y: -y * zoom + 10, zoom };
    centered = true;
    invalidate();
  }

  const resize = new ResizeObserver(([entry]) => {
    const { width: w, height: h } = entry.contentRect;
    if (!w || !h) return;
    width = w;
    height = h;
    pixelRatio = Math.min(1.5, devicePixelRatio || 1);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    if (centered) center();
    else invalidate();
  });
  resize.observe(canvas);

  function zoomBy(factor, x = width / 2, y = height / 2) {
    const next = Math.max(0.10, Math.min(2.8, view.zoom * factor));
    const scale = next / view.zoom;
    const offsetX = x - width / 2;
    const offsetY = y - height / 2;
    view = { x: offsetX - (offsetX - view.x) * scale, y: offsetY - (offsetY - view.y) * scale, zoom: next };
    centered = false;
    invalidate();
  }

  const local = (event) => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, ...local(event));
  }, { passive: false, signal });

  canvas.addEventListener("pointerdown", (event) => {
    if (pointer || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: view.x, y: view.y, dragging: false };
  }, { signal });
  canvas.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.startX;
    const dy = event.clientY - pointer.startY;
    if (Math.abs(dx) + Math.abs(dy) < 5 && !pointer.dragging) return;
    pointer.dragging = true;
    view.x = pointer.x + dx;
    view.y = pointer.y + dy;
    centered = false;
    invalidate();
  }, { signal });
  canvas.addEventListener("pointerup", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const { dragging } = pointer;
    pointer = undefined;
    if (dragging) return;
    const [x, y] = local(event);
    const fieldX = (x - width / 2 - view.x) / view.zoom;
    const fieldY = (y - height / 2 - view.y) / view.zoom;
    const item = items.findLast(({ x, y, design }) => Math.abs(x - fieldX) < design.size * PROJECT_X &&
      fieldY >= y - design.height - 16 && fieldY <= y + design.size * PROJECT_Y * 2);
    select(item?.building.id ?? "");
  }, { signal });
  canvas.addEventListener("lostpointercapture", () => { pointer = undefined; }, { signal });
  canvas.addEventListener("keydown", (event) => {
    const directions = { ArrowLeft: [32, 0], ArrowRight: [-32, 0], ArrowUp: [0, 32], ArrowDown: [0, -32] };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    view.x += direction[0];
    view.y += direction[1];
    centered = false;
    invalidate();
  }, { signal });

  signal.addEventListener("abort", () => {
    resize.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  }, { once: true });

  return {
    center, zoomBy,
    setBuildings(buildings) {
      const first = !bounds;
      bounds = { left: -500, right: 500, top: -400, bottom: 400 };
      items = buildings.map((building) => {
        const kind = drawingType(building.type);
        const design = silhouettes[kind];
        const [x, y] = project(building.x, building.y);
        bounds.left = Math.min(bounds.left, building.x - 30);
        bounds.right = Math.max(bounds.right, building.x + design.size + 30);
        bounds.top = Math.min(bounds.top, building.y - 30);
        bounds.bottom = Math.max(bounds.bottom, building.y + design.size + 30);
        return { building, kind, design, x, y };
      }).sort((a, b) => a.y - b.y);
      if (first || centered) center();
      else invalidate();
    },
    highlight(id, choices) {
      selected = id;
      eligible = new Set(choices);
      invalidate();
    },
  };
}
