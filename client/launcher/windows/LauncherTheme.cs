using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class LauncherTheme
{
    private const int CaptionColor = 35;
    private const int CaptionTextColor = 36;
    internal static readonly Color Canvas = Color.FromArgb(18, 21, 20);
    internal static readonly Color Rail = Color.FromArgb(23, 27, 25);
    internal static readonly Color Surface = Color.FromArgb(31, 36, 32);
    internal static readonly Color FieldFill = Color.FromArgb(22, 26, 23);
    internal static readonly Color Line = Color.FromArgb(63, 71, 63);
    internal static readonly Color Paper = Color.FromArgb(244, 246, 237);
    internal static readonly Color Muted = Color.FromArgb(175, 187, 174);
    internal static readonly Color Accent = Color.FromArgb(218, 241, 136);
    internal static readonly Color Ink = Color.FromArgb(23, 30, 15);
    internal static readonly Color Error = Color.FromArgb(255, 171, 158);
    private static readonly Color Hover = Color.FromArgb(52, 63, 52);
    private static readonly Color Selected = Color.FromArgb(52, 67, 44);

    internal static readonly Font Body = new Font("Segoe UI", 10);
    internal static readonly Font Small = new Font("Segoe UI", 9);
    internal static readonly Font Strong = new Font("Segoe UI", 10, FontStyle.Bold);
    internal static readonly Font Heading = new Font("Segoe UI", 17, FontStyle.Bold);
    internal static readonly Font Brand = new Font("Segoe UI", 14, FontStyle.Bold);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int color, int size);

    internal static void StyleCaption(IntPtr window)
    {
        if (SystemInformation.HighContrast) return;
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
        button.FlatAppearance.MouseOverBackColor = Hover;
        button.FlatAppearance.MouseDownBackColor = Selected;
        return button;
    }

    internal static void Primary(Button button)
    {
        button.BackColor = Accent;
        button.ForeColor = Ink;
        button.FlatAppearance.BorderColor = Accent;
        button.FlatAppearance.MouseOverBackColor = Color.FromArgb(233, 250, 173);
        button.FlatAppearance.MouseDownBackColor = Color.FromArgb(187, 214, 108);
    }

    internal static void Navigation(Button button, bool active)
    {
        button.BackColor = active ? Selected : Rail;
        button.ForeColor = active ? Accent : Muted;
        button.FlatAppearance.BorderColor = active ? Color.FromArgb(121, 142, 85) : Rail;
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
            ColumnHeadersHeight = 37, ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None,
            CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal,
            ColumnHeadersDefaultCellStyle = new DataGridViewCellStyle
            {
                Font = Strong, Padding = new Padding(10, 0, 4, 0), BackColor = Surface, ForeColor = Muted,
                SelectionBackColor = Surface, SelectionForeColor = Muted,
            },
            DefaultCellStyle = new DataGridViewCellStyle
            {
                Font = Body, Padding = new Padding(10, 0, 4, 0), BackColor = FieldFill, ForeColor = Paper,
                SelectionBackColor = Selected, SelectionForeColor = Paper, WrapMode = DataGridViewTriState.False,
            },
        };
        list.RowTemplate.Height = 32;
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

internal sealed class LauncherCover : Panel
{
    private readonly Bitmap artwork;
    internal int Inset { get { return LogicalToDevice(30); } }

    internal LauncherCover()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        AccessibleName = "Quintal dos Monstros";
        using (Stream stream = typeof(LauncherCover).Assembly.GetManifestResourceStream("fortaleza.png"))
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
        args.Graphics.DrawImage(artwork, (bounds.Width - width) / 2, (bounds.Height - height) * 0.22f, width, height);

        var shade = new Rectangle(0, bounds.Height / 3, bounds.Width, bounds.Height - bounds.Height / 3);
        using (var gradient = new LinearGradientBrush(shade, Color.Transparent, Color.FromArgb(246, 12, 16, 13),
            LinearGradientMode.Vertical))
            args.Graphics.FillRectangle(gradient, shade);

        int y = bounds.Height - LogicalToDevice(187);
        float titleSize = Math.Min(LogicalToDevice(47), (bounds.Width - 2 * Inset) / 7.4f);
        if (titleSize < 1) return;
        using (var title = new Font("Segoe UI Black", titleSize, FontStyle.Regular, GraphicsUnit.Pixel))
        {
            TextRenderer.DrawText(args.Graphics, "QUINTAL DOS", title, new Point(Inset, y),
                LauncherTheme.Paper, TextFormatFlags.NoPadding);
            TextRenderer.DrawText(args.Graphics, "MONSTROS", title, new Point(Inset, y + (int)titleSize + LogicalToDevice(1)),
                LauncherTheme.Accent, TextFormatFlags.NoPadding);
        }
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
