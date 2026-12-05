using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class LauncherTheme
{
    private const int ImmersiveDarkMode = 20;
    private const int CaptionColor = 35;
    private const int CaptionTextColor = 36;
    internal static readonly Color Canvas = Color.FromArgb(13, 21, 23);
    internal static readonly Color Rail = Color.FromArgb(17, 28, 30);
    internal static readonly Color Surface = Color.FromArgb(21, 34, 37);
    internal static readonly Color Raised = Color.FromArgb(29, 45, 48);
    internal static readonly Color FieldFill = Color.FromArgb(16, 26, 29);
    internal static readonly Color Line = Color.FromArgb(44, 64, 67);
    internal static readonly Color Paper = Color.FromArgb(241, 246, 243);
    internal static readonly Color Muted = Color.FromArgb(170, 192, 189);
    internal static readonly Color Accent = Color.FromArgb(137, 229, 196);
    internal static readonly Color Ink = Color.FromArgb(16, 41, 33);
    internal static readonly Color Error = Color.FromArgb(255, 171, 158);
    internal static readonly Color Selected = Color.FromArgb(32, 62, 55);
    internal static readonly Color AccentBorder = Color.FromArgb(76, 118, 107);

    internal static readonly Font Body = new Font("Segoe UI", 10);
    internal static readonly Font Small = new Font("Segoe UI", 9);
    internal static readonly Font Strong = new Font("Segoe UI", 10, FontStyle.Bold);
    internal static readonly Font Heading = new Font("Segoe UI", 18, FontStyle.Bold);
    internal static readonly Font Brand = new Font("Segoe UI", 14, FontStyle.Bold);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int color, int size);

    internal static void StyleCaption(IntPtr window)
    {
        if (SystemInformation.HighContrast) return;
        int dark = 1;
        DwmSetWindowAttribute(window, ImmersiveDarkMode, ref dark, sizeof(int));
        int color = ColorTranslator.ToWin32(Rail);
        int text = ColorTranslator.ToWin32(Paper);
        DwmSetWindowAttribute(window, CaptionColor, ref color, sizeof(int));
        DwmSetWindowAttribute(window, CaptionTextColor, ref text, sizeof(int));
    }

    internal static Button Button(string label)
    {
        var button = new Button
        {
            Text = label, FlatStyle = FlatStyle.Flat, Cursor = Cursors.Hand, Font = Strong,
            BackColor = Surface, ForeColor = Paper, UseVisualStyleBackColor = false, AutoSize = true,
            MinimumSize = new Size(0, 37), Padding = new Padding(8, 0, 8, 0), Margin = new Padding(0, 3, 8, 3),
        };
        button.FlatAppearance.BorderColor = Line;
        button.FlatAppearance.MouseOverBackColor = Raised;
        button.FlatAppearance.MouseDownBackColor = Selected;
        return button;
    }

    internal static void Primary(Button button)
    {
        button.BackColor = Accent;
        button.ForeColor = Ink;
        button.FlatAppearance.BorderColor = Accent;
        button.FlatAppearance.MouseOverBackColor = Color.FromArgb(169, 244, 216);
        button.FlatAppearance.MouseDownBackColor = Color.FromArgb(95, 195, 159);
    }

    internal static void Navigation(Button button, bool active)
    {
        button.BackColor = active ? Selected : Rail;
        button.ForeColor = active ? Accent : Muted;
        button.FlatAppearance.BorderColor = active ? AccentBorder : Rail;
    }

    internal static void Link(Button button)
    {
        button.BackColor = Surface;
        button.ForeColor = Accent;
        button.FlatAppearance.BorderColor = Surface;
    }

    internal static Control Field(TextBox input, int width)
    {
        var frame = new Panel
        {
            Width = width, Height = 39, BackColor = FieldFill, Margin = new Padding(0, 3, 9, 3),
        };
        input.BorderStyle = BorderStyle.None;
        input.BackColor = FieldFill;
        input.ForeColor = Paper;
        input.Font = Body;
        frame.Controls.Add(input);
        frame.Layout += delegate
        {
            input.SetBounds(10, (frame.ClientSize.Height - input.PreferredHeight) / 2, Math.Max(0, frame.Width - 20), input.PreferredHeight);
        };
        frame.Paint += delegate(object sender, PaintEventArgs args)
        {
            using (var border = new Pen(input.Focused ? Accent : Line))
                args.Graphics.DrawRectangle(border, 0, 0, frame.Width - 1, frame.Height - 1);
        };
        frame.Click += delegate { input.Focus(); };
        input.GotFocus += delegate { frame.Invalidate(); };
        input.LostFocus += delegate { frame.Invalidate(); };
        return frame;
    }

    internal static void StyleChoices(ComboBox combo)
    {
        combo.BackColor = FieldFill;
        combo.ForeColor = Paper;
        combo.FlatStyle = FlatStyle.Flat;
        combo.Font = Body;
        combo.Margin = new Padding(0, 9, 9, 3);
        combo.DrawMode = DrawMode.OwnerDrawFixed;
        combo.ItemHeight = 24;
        combo.DrawItem += delegate(object sender, DrawItemEventArgs args)
        {
            if (args.Index < 0) return;
            bool selected = (args.State & DrawItemState.Selected) != 0;
            using (var fill = new SolidBrush(selected ? Selected : FieldFill))
                args.Graphics.FillRectangle(fill, args.Bounds);
            TextRenderer.DrawText(args.Graphics, combo.GetItemText(combo.Items[args.Index]), Body, args.Bounds,
                Paper, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
            args.DrawFocusRectangle();
        };
    }

    internal static DataGridView PlayerList(params string[] headers)
    {
        var list = new DataGridView
        {
            Dock = DockStyle.Fill, BorderStyle = BorderStyle.None, BackgroundColor = FieldFill, GridColor = Line,
            EnableHeadersVisualStyles = false, RowHeadersVisible = false, Margin = Padding.Empty, ReadOnly = true,
            SelectionMode = DataGridViewSelectionMode.FullRowSelect, MultiSelect = false, AllowUserToAddRows = false,
            AllowUserToDeleteRows = false, AllowUserToResizeRows = false, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill,
            ColumnHeadersHeightSizeMode = DataGridViewColumnHeadersHeightSizeMode.DisableResizing,
            ColumnHeadersHeight = 42, ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None,
            CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal,
            ColumnHeadersDefaultCellStyle = new DataGridViewCellStyle
            {
                Font = Strong, Padding = new Padding(12, 0, 5, 0), BackColor = Raised, ForeColor = Paper,
                SelectionBackColor = Raised, SelectionForeColor = Paper,
            },
            DefaultCellStyle = new DataGridViewCellStyle
            {
                Font = Body, Padding = new Padding(10, 0, 4, 0), BackColor = FieldFill, ForeColor = Paper,
                SelectionBackColor = Selected, SelectionForeColor = Paper, WrapMode = DataGridViewTriState.False,
            },
        };
        list.AlternatingRowsDefaultCellStyle.BackColor = Rail;
        list.RowTemplate.Height = 39;
        foreach (string header in headers)
        {
            list.Columns.Add(new DataGridViewTextBoxColumn
            {
                HeaderText = header, FillWeight = list.Columns.Count == 0 ? 180 : 100,
                SortMode = DataGridViewColumnSortMode.NotSortable,
            });
        }
        return list;
    }
}

internal sealed class LauncherMark : Control
{
    internal LauncherMark()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        Size = new Size(42, 42);
        Margin = new Padding(0, 0, 0, 12);
        BackColor = LauncherTheme.Rail;
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        int w = ClientSize.Width - 2, h = ClientSize.Height - 2;
        if (w < 4 || h < 4) return;
        int corner = Math.Max(2, Math.Min(w, h) / 3);
        args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var shape = new GraphicsPath())
        using (var color = new SolidBrush(LauncherTheme.Selected))
        using (var border = new Pen(LauncherTheme.AccentBorder))
        {
            shape.AddArc(1, 1, corner, corner, 180, 90);
            shape.AddArc(1 + w - corner, 1, corner, corner, 270, 90);
            shape.AddArc(1 + w - corner, 1 + h - corner, corner, corner, 0, 90);
            shape.AddArc(1, 1 + h - corner, corner, corner, 90, 90);
            shape.CloseFigure();
            args.Graphics.FillPath(color, shape);
            args.Graphics.DrawPath(border, shape);
        }
        TextRenderer.DrawText(args.Graphics, "Q", LauncherTheme.Heading, ClientRectangle, LauncherTheme.Accent,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
    }
}

internal sealed class LauncherCover : Panel
{
    private readonly Bitmap artwork;
    private int Inset { get { return LogicalToDevice(34); } }

    internal LauncherCover()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        AccessibleName = "Quintal dos Monstros";
        using (Stream stream = typeof(LauncherCover).Assembly.GetManifestResourceStream("fortaleza-qdm.jpg"))
        using (Image image = Image.FromStream(stream))
            artwork = new Bitmap(image);
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        Rectangle bounds = ClientRectangle;
        if (bounds.Width == 0 || bounds.Height == 0) return;
        float scale = Math.Max((float)bounds.Width / artwork.Width, (float)bounds.Height / artwork.Height);
        float width = artwork.Width * scale;
        float height = artwork.Height * scale;
        args.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
        args.Graphics.DrawImage(artwork, (bounds.Width - width) * 0.72f, (bounds.Height - height) / 2, width, height);
        Color clearCanvas = Color.FromArgb(0, LauncherTheme.Canvas);
        using (var shade = new LinearGradientBrush(bounds, Color.FromArgb(232, LauncherTheme.Canvas),
            clearCanvas, LinearGradientMode.Horizontal))
            args.Graphics.FillRectangle(shade, bounds);
        using (var shade = new LinearGradientBrush(bounds, clearCanvas,
            Color.FromArgb(225, LauncherTheme.Canvas), LinearGradientMode.Vertical))
            args.Graphics.FillRectangle(shade, bounds);

        float titleSize = Math.Min(LogicalToDevice(68), (bounds.Width - 2 * Inset) / 6.4f);
        if (titleSize < 1) return;
        int y = Math.Max(LogicalToDevice(44), bounds.Height - (int)(titleSize * 2.1) - LogicalToDevice(94));
        TextRenderer.DrawText(args.Graphics, "SERVIDOR COMUNITÁRIO", LauncherTheme.Strong,
            new Point(Inset, y - LogicalToDevice(27)), LauncherTheme.Accent, TextFormatFlags.NoPadding);
        using (var title = new Font("Segoe UI", titleSize, FontStyle.Bold, GraphicsUnit.Pixel))
        {
            TextRenderer.DrawText(args.Graphics, "Quintal dos", title, new Point(Inset, y),
                LauncherTheme.Paper, TextFormatFlags.NoPadding);
            TextRenderer.DrawText(args.Graphics, "Monstros", title, new Point(Inset, y + (int)titleSize),
                LauncherTheme.Accent, TextFormatFlags.NoPadding);
        }
        var copy = new Rectangle(Inset, y + (int)(titleSize * 2) + LogicalToDevice(17),
            bounds.Width - 2 * Inset, LogicalToDevice(63));
        TextRenderer.DrawText(args.Graphics, "Construa seu quintal e defenda seu território.", LauncherTheme.Body,
            copy, LauncherTheme.Paper, TextFormatFlags.NoPadding | TextFormatFlags.WordBreak);
        using (var border = new Pen(LauncherTheme.Line))
            args.Graphics.DrawRectangle(border, 0, 0, bounds.Width - 1, bounds.Height - 1);
    }

    private int LogicalToDevice(int value)
    {
        return IsHandleCreated ? LogicalToDeviceUnits(value) : value;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && artwork != null) artwork.Dispose();
        base.Dispose(disposing);
    }
}
