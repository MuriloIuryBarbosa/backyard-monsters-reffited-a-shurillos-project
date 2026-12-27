import { action, actions, card, element, field, form, heading, note } from "./panel-ui.js";
import { carouselImagePath, carouselImageUrl, webLink } from "./panel-carousel.js?v=1";

const route = "moderation/launcher-carousel";
const defaultArtwork = "/brand/fortaleza-qdm.jpg";

export async function encodeCarouselImage(file) {
  if (!file || !["image/jpeg", "image/png"].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw new Error("Escolha um JPG ou PNG de até 20 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width > 12000 || bitmap.height > 12000 || bitmap.width * bitmap.height > 40_000_000)
      throw new Error("As dimensões da imagem são grandes demais.");
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    for (const maxWidth of [1600, 1100, 800]) {
      const scale = Math.min(1, maxWidth / bitmap.width, maxWidth * .625 / bitmap.height);
      canvas.width = Math.max(1, Math.floor(bitmap.width * scale));
      canvas.height = Math.max(1, Math.floor(bitmap.height * scale));
      context.fillStyle = "#0d1517";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", .82));
      if (!jpeg || jpeg.size > 600_000) continue;
      const bytes = new Uint8Array(await jpeg.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    }
    throw new Error("Não foi possível reduzir o tamanho da imagem.");
  } finally {
    bitmap.close();
  }
}

export async function carouselManagement({ root, api, run, signal, feedback }) {
  const slots = element("div", { className: "carousel-slot-list" });
  const editor = element("div", { className: "section-stack" });
  let selected = 1, slides = [], editorVersion = 0, currentImageUrl, dirty = false;
  const revokePreview = () => {
    if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
    currentImageUrl = undefined;
  };
  signal.addEventListener("abort", revokePreview, { once: true });

  async function load(slot = selected) {
    const response = await api(route);
    if (signal.aborted) return;
    slides = response.slides;
    selected = slot;
    await display();
  }

  async function display() {
    const version = ++editorVersion;
    dirty = false;
    revokePreview();
    slots.replaceChildren(...slides.map((slide) => {
      const button = action(String(slide.slot), run(async () => {
        if (slide.slot === selected) return;
        if (dirty && !window.confirm("Descartar as alterações deste slot?")) return;
        selected = slide.slot;
        await display();
      }));
      button.replaceChildren(element("strong", {}, `Slot ${slide.slot} · ${slide.active ? "Visível" : "Oculto"}`),
        element("small", {}, slide.title || "Vazio"));
      button.setAttribute("aria-pressed", String(slide.slot === selected));
      return button;
    }));
    const slide = slides.find((item) => item.slot === selected);
    if (!slide) { editor.replaceChildren(note("Slot indisponível.")); return; }
    const preview = element("img", { className: "carousel-image-preview", src: defaultArtwork, alt: "Prévia da imagem da notícia" });
    const status = note(slide.hasImage ? "Carregando imagem personalizada…" : "Arte padrão do launcher");
    const upload = element("input", { type: "file", accept: "image/jpeg,image/png" });
    const uploadError = element("p", { className: "feedback error", role: "alert", hidden: true });
    let imageChanged = false, imageBase64 = null, preparing = false;
    const remove = action("Remover imagem", () => {
      revokePreview();
      preview.src = defaultArtwork;
      imageChanged = true;
      imageBase64 = null;
      dirty = true;
      status.textContent = "Arte padrão do launcher";
      remove.hidden = true;
      upload.value = "";
    });
    remove.hidden = !slide.hasImage;
    const fields = [
      element("label", {}, element("input", { type: "checkbox", name: "active", checked: slide.active }), "Exibir no carrossel e na loja quando houver imagem"),
      field("Título", "text", "title", { value: slide.title, maxLength: 90, required: false }),
      element("label", {}, "Subtexto", element("textarea", { name: "subtitle", value: slide.subtitle, maxLength: 300, rows: 5 })),
      field("Link (opcional)", "url", "linkUrl", { value: slide.linkUrl, maxLength: 2048, required: false }),
      field("Texto do botão (opcional)", "text", "linkText", { value: slide.linkText, maxLength: 32, required: false }),
    ];
    const details = element("div", { className: "section-stack" }, ...fields);
    const imageEditor = element("div", { className: "carousel-image-editor" }, heading("Imagem de fundo", "h3"), preview, status,
      element("label", {}, "Escolher imagem", upload), remove, uploadError);
    const save = form([heading(`Editar slot ${slide.slot}`, "h3"), element("div", { className: "carousel-editor-grid" }, details, imageEditor)],
      "Salvar slot", run(async (values) => {
        if (preparing) throw new Error("Aguarde a preparação da imagem.");
        const update = { revision: slide.revision, active: Boolean(values.active), title: values.title.trim(),
          subtitle: values.subtitle.trim(), linkUrl: values.linkUrl.trim(), linkText: values.linkText.trim() };
        if (update.active && !update.title) throw new Error("Informe o título do slot ativo.");
        if (update.linkUrl && !webLink(update.linkUrl)) throw new Error("Informe um link HTTP ou HTTPS válido.");
        if (imageChanged) update.imageBase64 = imageBase64;
        await api(route + "/" + slide.slot, "PUT", update);
        if (signal.aborted) return;
        dirty = false;
        await load(slide.slot);
        feedback("Slot " + slide.slot + " atualizado.");
      }));
    save.addEventListener("input", () => { dirty = true; });
    editor.replaceChildren(save);

    upload.addEventListener("change", async () => {
      if (!upload.files.length) return;
      preparing = true;
      upload.disabled = true;
      const submit = save.querySelector("button[type=submit]");
      submit.disabled = true;
      uploadError.hidden = true;
      try {
        const encoded = await encodeCarouselImage(upload.files[0]);
        if (signal.aborted || version !== editorVersion) return;
        revokePreview();
        currentImageUrl = carouselImageUrl(encoded);
        preview.src = currentImageUrl;
        imageBase64 = encoded;
        imageChanged = true;
        dirty = true;
        remove.hidden = false;
        status.textContent = "Imagem personalizada";
      } catch (error) {
        if (signal.aborted || version !== editorVersion) return;
        uploadError.textContent = error.message || "Não foi possível preparar a imagem.";
        uploadError.hidden = false;
      } finally {
        preparing = false;
        upload.disabled = submit.disabled = false;
      }
    });

    if (slide.hasImage) {
      try {
        const { imageBase64: existing } = await api(carouselImagePath(route, slide));
        if (signal.aborted || version !== editorVersion || imageChanged) return;
        revokePreview();
        currentImageUrl = carouselImageUrl(existing);
        preview.src = currentImageUrl;
        status.textContent = "Imagem personalizada";
      } catch {
        if (!signal.aborted && version === editorVersion && !imageChanged) status.textContent = "Imagem indisponível no momento";
      }
    }
  }

  root.replaceChildren(heading("Carrossel e loja do jogo"), note("As cinco posições são compartilhadas com o launcher e o site. As imagens personalizadas dos slots ativos também aparecem na aba Mercadorias da loja do jogo; o link opcional abre ao clicar na imagem."),
    actions(action("Atualizar", run(async () => {
      if (dirty && !window.confirm("Descartar as alterações deste slot?")) return;
      await load();
    }))), slots, editor);
  await load();
}
