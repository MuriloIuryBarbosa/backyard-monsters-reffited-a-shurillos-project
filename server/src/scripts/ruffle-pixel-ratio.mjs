// Ruffle 0.8.0 gets both the viewport and input scaling from this wasm-bindgen import.
// Apply the cap there so Ruffle can keep its pointer transform aligned with the canvas.
export function limitRufflePixelRatio(source) {
  const accessor = /(__wbg_devicePixelRatio_[\da-f]+:function\((\w+)\)\{return )((?:\w+\(\2\)|\2)\.devicePixelRatio)(\})/g;
  let count = 0;
  const patched = source.replace(accessor, (_, exportStart, parameter, density, exportEnd) => {
    count++;
    return exportStart + "Math.min(" + density + ",globalThis.bymrRufflePixelRatioLimit??Infinity)" + exportEnd;
  });
  if (count !== 2) throw new Error("Ruffle's devicePixelRatio binding changed. Check the WebAssembly and MVP imports before building.");
  return patched;
}
