using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const string CarouselApi = "launcher-carousel";
    private const string CarouselModerationApi = "moderation/launcher-carousel";
    private readonly AccountApi publicHomeApi = new AccountApi();
    private readonly Timer carouselTimer = new Timer { Interval = 8000 };
    private readonly Dictionary<string, Bitmap> carouselImages = new Dictionary<string, Bitmap>();
    private readonly HashSet<string> loadingCarouselImages = new HashSet<string>();
    private CarouselSlide[] carouselSlides = new CarouselSlide[0];
    private LauncherCover carouselCover;
    private TableLayoutPanel carouselPanel;
    private Button carouselPrevious, carouselNext, carouselPause, editCarouselButton;
    private Button[] carouselIndicators;
    private int carouselIndex;
    private bool carouselPaused, fetchingCarousel;
    private long carouselRequest;

    private Control BuildCarousel()
    {
        carouselPanel = new TableLayoutPanel { Dock = DockStyle.Fill, Margin = Padding.Empty, ColumnCount = 1, RowCount = 3 };
        carouselPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 48));
        carouselPanel.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        carouselPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 56));
        serverStatus.Dock = DockStyle.Fill;
        serverStatus.AutoEllipsis = true;
        carouselPanel.Controls.Add(serverStatus, 0, 0);
        carouselCover = new LauncherCover { Dock = DockStyle.Fill, Margin = Padding.Empty };
        carouselCover.LinkRequested += OpenCarouselLink;
        carouselPanel.Controls.Add(carouselCover, 0, 1);

        var controls = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill, Margin = Padding.Empty, Padding = new Padding(8, 8, 4, 4),
            BackColor = LauncherTheme.Surface, WrapContents = false,
        };
        carouselPrevious = CarouselButton("‹", "Notícia anterior", () => MoveCarousel(-1), 36);
        carouselNext = CarouselButton("›", "Próxima notícia", () => MoveCarousel(1), 36);
        controls.Controls.Add(carouselPrevious);
        carouselIndicators = new Button[5];
        for (int i = 0; i < carouselIndicators.Length; i++)
        {
            int index = i;
            carouselIndicators[i] = CarouselButton((i + 1).ToString(), "Exibir notícia " + (i + 1), () => SelectCarouselSlide(index), 34);
            controls.Controls.Add(carouselIndicators[i]);
        }
        controls.Controls.Add(carouselNext);
        carouselPaused = !SystemInformation.IsMenuAnimationEnabled;
        carouselPause = CarouselButton(carouselPaused ? "Reproduzir" : "Pausar", "Pausar ou retomar carrossel", ToggleCarouselPause, 90);
        controls.Controls.Add(carouselPause);
        carouselPanel.Controls.Add(controls, 0, 2);
        carouselTimer.Tick += delegate
        {
            if (UiActive && currentView == home && !startupUpdate.Visible && !busy && !carouselPaused &&
                !carouselPanel.ContainsFocus && !carouselPanel.RectangleToScreen(carouselPanel.ClientRectangle).Contains(Cursor.Position))
                MoveCarousel(1);
        };
        overviewTimer.Tick += RefreshCarousel;
        ShowCarouselSlide();
        return carouselPanel;
    }

    private static Button CarouselButton(string text, string name, Action action, int width)
    {
        var button = Button(text, action);
        button.AccessibleName = name;
        button.AutoSize = false;
        button.Size = new Size(width, 37);
        button.Padding = Padding.Empty;
        button.Margin = new Padding(0, 0, 4, 0);
        return button;
    }

    private void ToggleCarouselPause()
    {
        carouselPaused = !carouselPaused;
        carouselPause.Text = carouselPaused ? "Reproduzir" : "Pausar";
        RestartCarouselTimer();
    }

    private void RestartCarouselTimer()
    {
        carouselTimer.Stop();
        if (UiActive) carouselTimer.Start();
    }

    private void MoveCarousel(int direction)
    {
        if (carouselSlides.Length <= 1) return;
        SelectCarouselSlide((carouselIndex + direction + carouselSlides.Length) % carouselSlides.Length);
    }

    private void SelectCarouselSlide(int index)
    {
        if (index < 0 || index >= carouselSlides.Length) return;
        carouselIndex = index;
        ShowCarouselSlide();
        RestartCarouselTimer();
    }

    private static string CarouselImageKey(CarouselSlide slide)
    {
        return slide.slot + ":" + slide.revision;
    }

    private void ShowCarouselSlide()
    {
        CarouselSlide slide = carouselSlides.Length == 0 ? null : carouselSlides[carouselIndex];
        Bitmap image = null;
        if (slide != null) carouselImages.TryGetValue(CarouselImageKey(slide), out image);
        carouselCover.SetSlide(slide, image);
        bool multiple = carouselSlides.Length > 1;
        carouselPrevious.Enabled = carouselNext.Enabled = carouselPause.Enabled = multiple;
        for (int i = 0; i < carouselIndicators.Length; i++)
        {
            var button = carouselIndicators[i];
            button.Visible = i < carouselSlides.Length;
            if (i < carouselSlides.Length)
            {
                button.AccessibleName = "Exibir " + carouselSlides[i].title;
                button.AccessibleDescription = i == carouselIndex ? "Notícia atual" : "";
                LauncherTheme.Navigation(button, i == carouselIndex);
            }
        }
        if (slide != null && slide.hasImage && image == null) LoadCarouselImage(slide);
    }

    private async void RefreshCarousel(object sender, EventArgs e)
    {
        await LoadCarousel();
    }

    private async Task LoadCarousel(bool force = false)
    {
        if (!UiActive || (fetchingCarousel && !force)) return;
        fetchingCarousel = true;
        long request = ++carouselRequest;
        try
        {
            var feed = await publicHomeApi.Send<CarouselFeed>("GET", CarouselApi, cancellation: closing.Token);
            if (!UiActive || request != carouselRequest) return;
            var slides = (feed.slides ?? new CarouselSlide[0]).Where(item => item.active && item.slot >= 1 && item.slot <= 5)
                .OrderBy(item => item.slot).Take(5).ToArray();
            if (carouselSlides.Length == slides.Length && carouselSlides.Zip(slides,
                (old, current) => old.slot == current.slot && old.revision == current.revision).All(same => same))
            {
                // Retry a failed picture download without replacing visible content.
                ShowCarouselSlide();
                return;
            }
            int selectedSlot = carouselSlides.Length == 0 ? 0 : carouselSlides[carouselIndex].slot;
            carouselSlides = slides;
            carouselIndex = Math.Max(0, Array.FindIndex(slides, item => item.slot == selectedSlot));
            ShowCarouselSlide();
            var currentKeys = new HashSet<string>(slides.Where(item => item.hasImage).Select(CarouselImageKey));
            foreach (string key in carouselImages.Keys.Where(key => !currentKeys.Contains(key)).ToArray())
            {
                carouselImages[key].Dispose();
                carouselImages.Remove(key);
            }
            RestartCarouselTimer();
        }
        catch (Exception error)
        {
            if (UiActive && !(error is HttpRequestException) && !(error is AccountApiException) && !(error is TaskCanceledException))
                LauncherDiagnostics.Record(error);
        }
        finally { if (request == carouselRequest) fetchingCarousel = false; }
    }

    private async void LoadCarouselImage(CarouselSlide slide)
    {
        string key = CarouselImageKey(slide);
        if (!UiActive || !loadingCarouselImages.Add(key)) return;
        try
        {
            var data = await publicHomeApi.Send<CarouselImage>("GET", CarouselImagePath(CarouselApi, slide), cancellation: closing.Token);
            if (!UiActive || !carouselSlides.Any(item => CarouselImageKey(item) == key)) return;
            var bitmap = DecodeCarouselImage(data.imageBase64);
            carouselImages.Add(key, bitmap);
            if (carouselSlides.Length > 0 && CarouselImageKey(carouselSlides[carouselIndex]) == key)
                carouselCover.SetSlide(carouselSlides[carouselIndex], bitmap);
        }
        catch (Exception error)
        {
            if (UiActive && !(error is HttpRequestException) && !(error is AccountApiException) && !(error is TaskCanceledException))
                LauncherDiagnostics.Record(error);
        }
        finally { loadingCarouselImages.Remove(key); }
    }

    private static string CarouselImagePath(string route, CarouselSlide slide)
    {
        return route + "/" + slide.slot + "/image?revision=" + slide.revision;
    }

    internal static Uri CarouselLink(string value)
    {
        Uri uri;
        if (string.IsNullOrWhiteSpace(value) ||
            (!value.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && !value.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) ||
            !Uri.TryCreate(value, UriKind.Absolute, out uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp) || uri.UserInfo.Length != 0 || uri.Host.Length == 0)
            return null;
        return uri;
    }

    private void OpenCarouselLink(Uri uri)
    {
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { Note("Não foi possível abrir o link.", true); }
    }

    private void DisposeCarousel()
    {
        carouselTimer.Dispose();
        foreach (Bitmap bitmap in carouselImages.Values) bitmap.Dispose();
        carouselImages.Clear();
    }

    private async Task EditCarousel()
    {
        var requestApi = api;
        while (UiActive && Moderator && requestApi == api)
        {
            var feed = await requestApi.Send<CarouselFeed>("GET", CarouselModerationApi, cancellation: closing.Token);
            if (!UiActive || !Moderator || requestApi != api) return;
            var selected = SelectCarouselSlot(feed.slides ?? new CarouselSlide[0]);
            if (selected == null) return;
            await EditCarouselSlot(requestApi, selected);
        }
    }

    private CarouselSlide SelectCarouselSlot(CarouselSlide[] slides)
    {
        using (var dialog = EventDialog("Gerenciar carrossel e loja do jogo", 720, 362))
        {
            var rows = LauncherTheme.PlayerList("Slot", "Título", "Situação");
            rows.Columns[0].FillWeight = 45;
            rows.Columns[1].FillWeight = 250;
            rows.Columns[2].FillWeight = 75;
            foreach (var slide in slides.OrderBy(item => item.slot))
                AddRow(rows, slide, slide.slot.ToString(), string.IsNullOrEmpty(slide.title) ? "Slot vazio" : slide.title,
                    slide.active ? "Visível" : "Oculto");
            var edit = LauncherTheme.Button("Editar slot");
            edit.DialogResult = DialogResult.OK;
            edit.Enabled = rows.Rows.Count > 0;
            rows.SelectionChanged += delegate { edit.Enabled = Selected<CarouselSlide>(rows) != null; };
            rows.CellDoubleClick += delegate(object sender, DataGridViewCellEventArgs e)
            {
                if (e.RowIndex >= 0) dialog.DialogResult = DialogResult.OK;
            };
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(16), RowCount = 3, ColumnCount = 1 };
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 30));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 47));
            layout.Controls.Add(Caption("Imagens dos slots ativos também aparecem em Mercadorias."), 0, 0);
            layout.Controls.Add(rows, 0, 1);
            var buttons = EventDialogButtons(dialog, edit);
            buttons.Controls[1].Text = "Fechar";
            layout.Controls.Add(buttons, 0, 2);
            dialog.Controls.Add(layout);
            LauncherTheme.StyleCaption(dialog.Handle);
            return dialog.ShowDialog(this) == DialogResult.OK ? Selected<CarouselSlide>(rows) : null;
        }
    }

    private async Task EditCarouselSlot(AccountApi requestApi, CarouselSlide slide)
    {
        Bitmap initialImage = null;
        if (slide.hasImage)
        {
            var data = await requestApi.Send<CarouselImage>("GET", CarouselImagePath(CarouselModerationApi, slide), cancellation: closing.Token);
            if (!UiActive || requestApi != api || !Moderator) return;
            initialImage = DecodeCarouselImage(data.imageBase64);
        }

        bool saved = false;
        using (var dialog = EventDialog("Editar notícia · Slot " + slide.slot, 820, 580))
        using (var preview = new PictureBox { Size = new Size(300, 190), SizeMode = PictureBoxSizeMode.Zoom, BackColor = LauncherTheme.FieldFill })
        {
            preview.AccessibleName = "Prévia da imagem da notícia";
            preview.Image = initialImage;
            var fields = Flow(true);
            fields.Padding = Padding.Empty;
            fields.AutoScroll = true;
            var title = new TextBox { AccessibleName = "Título", MaxLength = 90, Text = slide.title ?? "" };
            var subtitle = new TextBox { AccessibleName = "Subtexto", Multiline = true, MaxLength = 300, Width = 452, Height = 96,
                Text = slide.subtitle ?? "", ScrollBars = ScrollBars.Vertical, BackColor = LauncherTheme.FieldFill, ForeColor = LauncherTheme.Paper,
                BorderStyle = BorderStyle.FixedSingle };
            var link = new TextBox { AccessibleName = "Link", MaxLength = 2048, Text = slide.linkUrl ?? "" };
            var linkText = new TextBox { AccessibleName = "Texto do botão", MaxLength = 32, Text = slide.linkText ?? "" };
            var active = EventCheck("Exibir no carrossel e na loja quando houver imagem", slide.active);
            fields.Controls.Add(active);
            fields.Controls.Add(Caption("Título"));
            fields.Controls.Add(LauncherTheme.Field(title, 452));
            fields.Controls.Add(Caption("Subtexto"));
            fields.Controls.Add(subtitle);
            fields.Controls.Add(Caption("Link (opcional)"));
            fields.Controls.Add(LauncherTheme.Field(link, 452));
            fields.Controls.Add(Caption("Texto do botão (opcional)"));
            fields.Controls.Add(LauncherTheme.Field(linkText, 452));

            var images = Flow(true);
            images.Padding = Padding.Empty;
            images.Controls.Add(Caption("Imagem de fundo"));
            images.Controls.Add(preview);
            var imageStatus = Caption(slide.hasImage ? "Imagem personalizada" : "Arte padrão do launcher");
            images.Controls.Add(imageStatus);
            var imageButtons = Flow(false);
            imageButtons.Dock = DockStyle.None;
            imageButtons.AutoSize = true;
            imageButtons.Padding = Padding.Empty;
            bool imageChanged = false;
            string imageBase64 = null;
            var feedback = new Label { Dock = DockStyle.Fill, AutoEllipsis = true, ForeColor = LauncherTheme.Error, TextAlign = ContentAlignment.MiddleLeft };
            var choose = LauncherTheme.Button("Escolher imagem…");
            var remove = LauncherTheme.Button("Remover");
            remove.Enabled = slide.hasImage;
            choose.Click += delegate
            {
                using (var picker = new OpenFileDialog { Title = "Imagem da notícia", Filter = "Imagens (*.jpg;*.jpeg;*.png)|*.jpg;*.jpeg;*.png", CheckFileExists = true })
                {
                    if (picker.ShowDialog(dialog) != DialogResult.OK) return;
                    try
                    {
                        string encoded = EncodeCarouselImage(picker.FileName);
                        Bitmap replacement = DecodeCarouselImage(encoded);
                        if (preview.Image != null) preview.Image.Dispose();
                        preview.Image = replacement;
                        imageBase64 = encoded;
                        imageChanged = true;
                        remove.Enabled = true;
                        imageStatus.Text = "Imagem personalizada";
                        feedback.Text = "";
                    }
                    catch (Exception)
                    {
                        feedback.Text = "Não foi possível preparar a imagem. Escolha um JPG ou PNG de até 20 MB.";
                    }
                }
            };
            remove.Click += delegate
            {
                if (preview.Image != null) preview.Image.Dispose();
                preview.Image = null;
                imageBase64 = null;
                imageChanged = true;
                remove.Enabled = false;
                imageStatus.Text = "Arte padrão do launcher";
            };
            imageButtons.Controls.AddRange(new Control[] { choose, remove });
            images.Controls.Add(imageButtons);

            var content = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1 };
            content.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 472));
            content.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            content.Controls.Add(fields, 0, 0);
            content.Controls.Add(images, 1, 0);
            var save = LauncherTheme.Button("Salvar slot");
            var buttons = EventDialogButtons(dialog, save);
            bool saving = false;
            dialog.FormClosing += delegate(object sender, FormClosingEventArgs e) { if (saving) e.Cancel = true; };
            save.Click += async delegate
            {
                string target = link.Text.Trim();
                if (active.Checked && string.IsNullOrWhiteSpace(title.Text)) { feedback.Text = "Informe o título do slot ativo."; return; }
                if (target.Length > 0 && CarouselLink(target) == null) { feedback.Text = "Informe um link HTTP ou HTTPS válido."; return; }
                if (!Moderator || requestApi != api || saving || !UiActive) return;
                var update = new Dictionary<string, object>
                {
                    { "revision", slide.revision }, { "active", active.Checked }, { "title", title.Text.Trim() },
                    { "subtitle", subtitle.Text.Trim() }, { "linkUrl", target }, { "linkText", linkText.Text.Trim() },
                };
                if (imageChanged) update.Add("imageBase64", imageBase64);
                saving = true;
                content.Enabled = buttons.Enabled = false;
                feedback.Text = "Salvando notícia…";
                try
                {
                    await requestApi.Send<CarouselSlide>("PUT", CarouselModerationApi + "/" + slide.slot, update, closing.Token);
                    saved = true;
                }
                catch (AccountApiException error) { feedback.Text = error.Message; }
                catch (Exception) { feedback.Text = "Falha ao salvar. Verifique a conexão e tente novamente."; }
                finally
                {
                    saving = false;
                    if (!dialog.IsDisposed)
                    {
                        content.Enabled = buttons.Enabled = true;
                        if (saved) dialog.DialogResult = DialogResult.OK;
                    }
                }
            };
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(16), ColumnCount = 1, RowCount = 3 };
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 36));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 46));
            layout.Controls.Add(content, 0, 0);
            layout.Controls.Add(feedback, 0, 1);
            layout.Controls.Add(buttons, 0, 2);
            dialog.Controls.Add(layout);
            LauncherTheme.StyleCaption(dialog.Handle);
            try { dialog.ShowDialog(this); }
            finally { if (preview.Image != null) preview.Image.Dispose(); }
        }
        if (saved && UiActive)
        {
            await LoadCarousel(true);
            Note("Slot " + slide.slot + " atualizado.");
        }
    }

    private static Bitmap DecodeCarouselImage(string image)
    {
        if (string.IsNullOrEmpty(image) || image.Length > 800000) throw new InvalidDataException("Imagem inválida.");
        using (var stream = new MemoryStream(Convert.FromBase64String(image)))
        using (var source = Image.FromStream(stream, false, true))
        {
            if (source.Width > 1600 || source.Height > 1000) throw new InvalidDataException("Dimensões da imagem inválidas.");
            return new Bitmap(source);
        }
    }

    private static string EncodeCarouselImage(string path)
    {
        if (new FileInfo(path).Length > 20 * 1024 * 1024) throw new InvalidDataException("Imagem grande demais.");
        using (var stream = File.OpenRead(path))
        using (var source = Image.FromStream(stream, false, true))
        {
            if (source.Width > 12000 || source.Height > 12000 || (long)source.Width * source.Height > 40000000)
                throw new InvalidDataException("Dimensões da imagem grandes demais.");
            var jpeg = ImageCodecInfo.GetImageEncoders().First(codec => codec.FormatID == ImageFormat.Jpeg.Guid);
            foreach (int maxWidth in new[] { 1600, 1100, 800 })
            {
                double scale = Math.Min(1, Math.Min((double)maxWidth / source.Width, (double)maxWidth * 0.625 / source.Height));
                int width = Math.Max(1, (int)(source.Width * scale)), height = Math.Max(1, (int)(source.Height * scale));
                using (var canvas = new Bitmap(width, height, PixelFormat.Format24bppRgb))
                {
                    using (var graphics = Graphics.FromImage(canvas))
                    {
                        graphics.Clear(LauncherTheme.Canvas);
                        graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        graphics.DrawImage(source, 0, 0, width, height);
                    }
                    using (var buffer = new MemoryStream())
                    using (var parameters = new EncoderParameters(1))
                    {
                        parameters.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 82L);
                        canvas.Save(buffer, jpeg, parameters);
                        if (buffer.Length <= 600000) return Convert.ToBase64String(buffer.ToArray());
                    }
                }
            }
        }
        throw new InvalidDataException("Imagem grande demais.");
    }
}

public sealed class CarouselFeed { public CarouselSlide[] slides { get; set; } }
public sealed class CarouselImage { public string imageBase64 { get; set; } }
public sealed class CarouselSlide
{
    public int slot { get; set; }
    public bool active { get; set; }
    public string title { get; set; }
    public string subtitle { get; set; }
    public string linkUrl { get; set; }
    public string linkText { get; set; }
    public bool hasImage { get; set; }
    public int revision { get; set; }
}
