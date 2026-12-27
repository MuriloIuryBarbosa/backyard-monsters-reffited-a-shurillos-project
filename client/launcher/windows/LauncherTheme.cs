using System;
using System.Diagnostics;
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
    internal static readonly Color Canvas = Color.FromArgb(14, 20, 26);
    internal static readonly Color Rail = Color.FromArgb(19, 28, 35);
    internal static readonly Color Surface = Color.FromArgb(25, 36, 44);
    internal static readonly Color Raised = Color.FromArgb(35, 49, 59);
    internal static readonly Color FieldFill = Color.FromArgb(17, 26, 33);
    internal static readonly Color Line = Color.FromArgb(55, 72, 82);
    internal static readonly Color Paper = Color.FromArgb(241, 246, 243);
    internal static readonly Color Muted = Color.FromArgb(170, 192, 189);
    internal static readonly Color Accent = Color.FromArgb(137, 229, 196);
    internal static readonly Color Ink = Color.FromArgb(16, 41, 33);
    internal static readonly Color Error = Color.FromArgb(255, 171, 158);
    internal static readonly Color Danger = Color.FromArgb(255, 102, 102);
    internal static readonly Color Selected = Color.FromArgb(32, 62, 55);
    internal static readonly Color AccentBorder = Color.FromArgb(76, 118, 107);

    internal static readonly Font Body = new Font("Segoe UI", 10);
    internal static readonly Font Small = new Font("Segoe UI", 9);
    internal static readonly Font Strong = new Font("Segoe UI", 10, FontStyle.Bold);
    internal static readonly Font Heading = new Font("Segoe UI Semibold", 18);
    internal static readonly Font Metric = new Font("Segoe UI Semibold", 27);
    internal static readonly Font Brand = new Font("Segoe UI", 12, FontStyle.Bold);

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
        var button = new RoundedLauncherButton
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
        button.FlatAppearance.MouseOverBackColor = active ? Selected : Raised;
        var rounded = button as RoundedLauncherButton;
        if (rounded != null) rounded.SetSidebarSelection(active);
        button.Invalidate();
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
        list.RowTemplate.Height = 44;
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

internal enum NavigationIcon { None, Home, Ranking, Attack, Friends, Chat, News, Shiny, Shield, Account, Bell, Logout }

internal static class LauncherIcons
{
    internal static void Draw(Graphics graphics, NavigationIcon icon, Rectangle bounds, Color color)
    {
        var state = graphics.Save();
        graphics.TranslateTransform(bounds.X, bounds.Y);
        graphics.ScaleTransform(bounds.Width / 24f, bounds.Height / 24f);
        using (var pen = new Pen(color, 1.8f))
        {
            pen.StartCap = pen.EndCap = LineCap.Round;
            pen.LineJoin = LineJoin.Round;
            switch (icon)
            {
                case NavigationIcon.Home:
                    graphics.DrawLines(pen, new[] { new Point(3, 10), new Point(12, 3), new Point(21, 10) });
                    graphics.DrawLines(pen, new[] { new Point(5, 9), new Point(5, 21), new Point(10, 21), new Point(10, 15),
                        new Point(14, 15), new Point(14, 21), new Point(19, 21), new Point(19, 9) });
                    break;
                case NavigationIcon.Ranking:
                    graphics.DrawRectangle(pen, 4, 14, 4, 7);
                    graphics.DrawRectangle(pen, 10, 9, 4, 12);
                    graphics.DrawRectangle(pen, 16, 3, 4, 18);
                    break;
                case NavigationIcon.Attack:
                    graphics.DrawLines(pen, new[] { new Point(8, 13), new Point(18, 3), new Point(21, 3),
                        new Point(21, 6), new Point(11, 16) });
                    graphics.DrawLine(pen, 7, 12, 12, 17);
                    graphics.DrawLine(pen, 9, 15, 4, 20);
                    break;
                case NavigationIcon.Friends:
                    graphics.DrawEllipse(pen, 5, 3, 8, 8);
                    graphics.DrawArc(pen, 2, 13, 14, 15, 180, 180);
                    graphics.DrawArc(pen, 14, 4, 6, 7, 270, 180);
                    graphics.DrawArc(pen, 13, 13, 9, 15, 270, 90);
                    break;
                case NavigationIcon.Chat:
                    graphics.DrawPolygon(pen, new[] { new Point(3, 4), new Point(21, 4), new Point(21, 16),
                        new Point(10, 16), new Point(5, 21), new Point(5, 16), new Point(3, 16) });
                    graphics.DrawLine(pen, 7, 8, 17, 8);
                    graphics.DrawLine(pen, 7, 12, 14, 12);
                    break;
                case NavigationIcon.News:
                    graphics.DrawRectangle(pen, 5, 3, 14, 18);
                    graphics.DrawLine(pen, 8, 7, 16, 7);
                    graphics.DrawLine(pen, 8, 11, 16, 11);
                    graphics.DrawLine(pen, 8, 15, 16, 15);
                    graphics.DrawLine(pen, 8, 18, 13, 18);
                    break;
                case NavigationIcon.Shiny:
                    graphics.DrawPolygon(pen, new[] { new Point(12, 3), new Point(21, 9), new Point(12, 21), new Point(3, 9) });
                    graphics.DrawLine(pen, 3, 9, 21, 9);
                    graphics.DrawLines(pen, new[] { new Point(9, 9), new Point(12, 21), new Point(15, 9) });
                    break;
                case NavigationIcon.Shield:
                    graphics.DrawPolygon(pen, new[] { new Point(12, 3), new Point(20, 6), new Point(20, 13),
                        new Point(18, 17), new Point(12, 21), new Point(6, 17), new Point(4, 13), new Point(4, 6) });
                    graphics.DrawLines(pen, new[] { new Point(8, 12), new Point(11, 15), new Point(16, 9) });
                    break;
                case NavigationIcon.Account:
                    graphics.DrawEllipse(pen, 8, 3, 8, 8);
                    graphics.DrawArc(pen, 4, 13, 16, 16, 180, 180);
                    break;
                case NavigationIcon.Bell:
                    graphics.DrawArc(pen, 6, 3, 12, 12, 180, 180);
                    graphics.DrawLines(pen, new[] { new Point(6, 9), new Point(6, 13), new Point(3, 17),
                        new Point(21, 17), new Point(18, 13), new Point(18, 9) });
                    graphics.DrawArc(pen, 10, 18, 4, 3, 0, 180);
                    break;
                case NavigationIcon.Logout:
                    graphics.DrawLines(pen, new[] { new Point(11, 4), new Point(4, 4), new Point(4, 20), new Point(11, 20) });
                    graphics.DrawLine(pen, 9, 12, 21, 12);
                    graphics.DrawLines(pen, new[] { new Point(16, 7), new Point(21, 12), new Point(16, 17) });
                    break;
            }
        }
        graphics.Restore(state);
    }
}

internal sealed class RoundedLauncherButton : Button
{
    private const int SidebarTransitionMs = 170;
    private bool hovered, pressed;
    private bool sidebarMotion, sidebarSelected;
    private Timer sidebarTimer;
    private readonly Stopwatch sidebarClock = new Stopwatch();
    private float hoverProgress, selectionProgress;
    private float startHover, startSelection, targetHover, targetSelection;
    private NavigationIcon navigationIcon;
    private bool iconOnly;
    private bool dangerStyle;
    private int badgeCount;

    internal RoundedLauncherButton()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    internal void EnableSidebarMotion()
    {
        sidebarMotion = true;
        UpdateSidebarMotion();
    }

    internal void SetNavigationIcon(NavigationIcon icon, bool onlyIcon)
    {
        navigationIcon = icon;
        iconOnly = onlyIcon;
        Invalidate();
    }

    internal void SetDangerStyle(bool enabled)
    {
        dangerStyle = enabled;
        Invalidate();
    }

    internal void SetBadgeCount(int count)
    {
        if (badgeCount == count) return;
        badgeCount = count;
        Invalidate();
    }

    internal void SetSidebarSelection(bool selected)
    {
        if (!sidebarMotion || sidebarSelected == selected) return;
        sidebarSelected = selected;
        UpdateSidebarMotion();
    }

    private void UpdateSidebarMotion()
    {
        if (!sidebarMotion) { Invalidate(); return; }
        if (Disposing || IsDisposed) return;

        if (sidebarTimer != null && sidebarTimer.Enabled) AdvanceSidebarMotion();
        targetHover = Enabled && hovered && !sidebarSelected ? 1f : 0f;
        targetSelection = sidebarSelected ? 1f : 0f;
        if (!Visible || !IsHandleCreated || !SystemInformation.IsMenuAnimationEnabled || SystemInformation.HighContrast)
        {
            SnapSidebarMotion();
            return;
        }
        if (hoverProgress == targetHover && selectionProgress == targetSelection)
        {
            SnapSidebarMotion();
            return;
        }
        startHover = hoverProgress;
        startSelection = selectionProgress;
        if (sidebarTimer == null)
        {
            sidebarTimer = new Timer { Interval = 16 };
            sidebarTimer.Tick += delegate { AdvanceSidebarMotion(); };
        }
        sidebarClock.Restart();
        sidebarTimer.Start();
        Invalidate();
    }

    private void AdvanceSidebarMotion()
    {
        if (!Visible || !IsHandleCreated || !SystemInformation.IsMenuAnimationEnabled || SystemInformation.HighContrast)
        {
            SnapSidebarMotion();
            return;
        }
        float elapsed = Math.Min(1f, (float)sidebarClock.Elapsed.TotalMilliseconds / SidebarTransitionMs);
        if (elapsed >= 1f) { SnapSidebarMotion(); return; }
        float remaining = 1f - elapsed;
        float eased = 1f - remaining * remaining * remaining;
        hoverProgress = startHover + (targetHover - startHover) * eased;
        selectionProgress = startSelection + (targetSelection - startSelection) * eased;
        Invalidate();
    }

    private void SnapSidebarMotion()
    {
        if (sidebarTimer != null) sidebarTimer.Stop();
        sidebarClock.Stop();
        hoverProgress = targetHover;
        selectionProgress = targetSelection;
        Invalidate();
    }

    private static Color Blend(Color from, Color to, float progress)
    {
        return Color.FromArgb(
            (int)Math.Round(from.R + (to.R - from.R) * progress),
            (int)Math.Round(from.G + (to.G - from.G) * progress),
            (int)Math.Round(from.B + (to.B - from.B) * progress));
    }

    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; UpdateSidebarMotion(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = pressed = false; UpdateSidebarMotion(); }
    protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); pressed = e.Button == MouseButtons.Left; Invalidate(); }
    protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); pressed = false; Invalidate(); }
    protected override void OnEnabledChanged(EventArgs e)
    {
        base.OnEnabledChanged(e);
        if (!sidebarMotion) return;
        if (!Enabled) pressed = false;
        hovered = Enabled && Visible && IsHandleCreated && ClientRectangle.Contains(PointToClient(Cursor.Position));
        UpdateSidebarMotion();
    }

    protected override void OnVisibleChanged(EventArgs e)
    {
        base.OnVisibleChanged(e);
        if (!sidebarMotion) return;
        if (!Visible) hovered = pressed = false;
        UpdateSidebarMotion();
    }

    protected override void OnHandleDestroyed(EventArgs e)
    {
        if (sidebarTimer != null) sidebarTimer.Stop();
        base.OnHandleDestroyed(e);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (sidebarMotion) UpdateSidebarMotion();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && sidebarTimer != null)
        {
            sidebarTimer.Dispose();
            sidebarTimer = null;
        }
        base.Dispose(disposing);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        bool highContrast = SystemInformation.HighContrast;
        if (highContrast && navigationIcon == NavigationIcon.None) { base.OnPaint(e); return; }
        if (Width < 3 || Height < 3) return;
        var bounds = new Rectangle(0, 0, Width - 1, Height - 1);
        int radius = Math.Min(10, Math.Min(bounds.Width, bounds.Height));
        Color fill = !Enabled ? LauncherTheme.FieldFill : pressed ? FlatAppearance.MouseDownBackColor :
            hovered ? FlatAppearance.MouseOverBackColor : BackColor;
        Color border = Focused && ShowFocusCues ? LauncherTheme.Accent : FlatAppearance.BorderColor;
        Color text = Enabled ? (dangerStyle ? LauncherTheme.Danger : ForeColor) : LauncherTheme.Muted;
        if (sidebarMotion)
        {
            fill = Blend(Blend(LauncherTheme.Rail, LauncherTheme.Raised, hoverProgress), LauncherTheme.Selected, selectionProgress);
            if (pressed && Enabled) fill = LauncherTheme.Selected;
            if (!Focused || !ShowFocusCues)
                border = Blend(Blend(LauncherTheme.Rail, LauncherTheme.Line, hoverProgress), LauncherTheme.AccentBorder, selectionProgress);
            Color idleText = dangerStyle ? LauncherTheme.Danger : LauncherTheme.Muted;
            Color activeText = dangerStyle ? Color.FromArgb(255, 143, 143) : LauncherTheme.Accent;
            text = Blend(idleText, activeText, selectionProgress);
            if (!Enabled) text = Blend(text, LauncherTheme.Rail, .22f);
        }
        if (highContrast)
        {
            bool active = sidebarSelected || BackColor == LauncherTheme.Selected;
            fill = active ? SystemColors.Highlight : SystemColors.Control;
            border = SystemColors.WindowText;
            text = !Enabled ? SystemColors.GrayText : active ? SystemColors.HighlightText : SystemColors.ControlText;
        }
        e.Graphics.Clear(Parent == null ? LauncherTheme.Canvas : Parent.BackColor);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var path = new GraphicsPath())
        using (var brush = new SolidBrush(fill))
        using (var pen = new Pen(border))
        {
            path.AddArc(0, 0, radius, radius, 180, 90);
            path.AddArc(bounds.Right - radius, 0, radius, radius, 270, 90);
            path.AddArc(bounds.Right - radius, bounds.Bottom - radius, radius, radius, 0, 90);
            path.AddArc(0, bounds.Bottom - radius, radius, radius, 90, 90);
            path.CloseFigure();
            e.Graphics.FillPath(brush, path);
            e.Graphics.DrawPath(pen, path);
        }
        if (sidebarMotion && selectionProgress > 0f && !iconOnly && !highContrast)
        {
            float center = Height / 2f;
            float halfLength = LogicalToDeviceUnits(8) * (.35f + .65f * selectionProgress);
            int x = LogicalToDeviceUnits(5);
            using (var pen = new Pen(Color.FromArgb((int)(255 * selectionProgress), LauncherTheme.Accent), LogicalToDeviceUnits(2)))
            {
                pen.StartCap = pen.EndCap = LineCap.Round;
                e.Graphics.DrawLine(pen, x, center - halfLength, x, center + halfLength);
            }
        }
        var area = new Rectangle(Padding.Left + 3, Padding.Top, Math.Max(1, Width - Padding.Horizontal - 6), Math.Max(1, Height - Padding.Vertical));
        if (navigationIcon != NavigationIcon.None)
        {
            int iconSize = LogicalToDeviceUnits(iconOnly ? 23 : 19);
            int left = iconOnly ? (Width - iconSize) / 2 : LogicalToDeviceUnits(13);
            LauncherIcons.Draw(e.Graphics, navigationIcon, new Rectangle(left, (Height - iconSize) / 2, iconSize, iconSize), text);
            int badgeWidth = DrawBadge(e.Graphics, highContrast);
            if (iconOnly) return;
            int textLeft = left + iconSize + LogicalToDeviceUnits(7);
            area = new Rectangle(textLeft, 0, Math.Max(1, Width - textLeft - badgeWidth - LogicalToDeviceUnits(8)), Height);
        }
        var align = TextAlign == ContentAlignment.MiddleLeft ? TextFormatFlags.Left : TextAlign == ContentAlignment.MiddleRight ?
            TextFormatFlags.Right : TextFormatFlags.HorizontalCenter;
        TextRenderer.DrawText(e.Graphics, Text, Font, area, text,
            align | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
    }

    private int DrawBadge(Graphics graphics, bool highContrast)
    {
        if (badgeCount <= 0) return 0;
        string label = badgeCount > 99 ? "99+" : badgeCount.ToString();
        int height = LogicalToDeviceUnits(17);
        int width = Math.Max(height, TextRenderer.MeasureText(graphics, label, LauncherTheme.Small, Size.Empty,
            TextFormatFlags.NoPadding).Width + LogicalToDeviceUnits(7));
        int right = Width - LogicalToDeviceUnits(iconOnly ? 2 : 7);
        int top = iconOnly ? LogicalToDeviceUnits(2) : (Height - height) / 2;
        var bounds = new Rectangle(right - width, top, width, height);
        Color fill = highContrast ? SystemColors.Highlight : LauncherTheme.Accent;
        Color text = highContrast ? SystemColors.HighlightText : LauncherTheme.Ink;
        using (var brush = new SolidBrush(fill))
        {
            graphics.FillEllipse(brush, bounds.X, bounds.Y, height, height);
            graphics.FillEllipse(brush, bounds.Right - height, bounds.Y, height, height);
            if (width > height) graphics.FillRectangle(brush, bounds.X + height / 2, bounds.Y, width - height, height);
        }
        TextRenderer.DrawText(graphics, label, LauncherTheme.Small, bounds, text,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        return width + LogicalToDeviceUnits(4);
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
    private Bitmap slideArtwork;
    private string headline = "Quintal dos Monstros";
    private string subtitle = "Construa seu quintal e defenda seu território.";
    private readonly Button linkButton = LauncherTheme.Button("Saiba mais");
    private Uri link;
    private int Inset { get { return LogicalToDevice(24); } }
    internal event Action<Uri> LinkRequested;

    internal LauncherCover()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        AccessibleName = "Quintal dos Monstros";
        using (Stream stream = typeof(LauncherCover).Assembly.GetManifestResourceStream("fortaleza-qdm.jpg"))
        using (Image image = Image.FromStream(stream))
            artwork = new Bitmap(image);
        linkButton.AutoSize = true;
        linkButton.Visible = false;
        LauncherTheme.Primary(linkButton);
        linkButton.Click += delegate
        {
            if (link != null && LinkRequested != null) LinkRequested(link);
        };
        Controls.Add(linkButton);
    }

    internal void SetSlide(CarouselSlide slide, Bitmap image)
    {
        headline = slide == null ? "Quintal dos Monstros" : slide.title;
        subtitle = slide == null ? "Construa seu quintal e defenda seu território." : slide.subtitle ?? "";
        slideArtwork = image;
        link = slide == null ? null : LauncherForm.CarouselLink(slide.linkUrl);
        linkButton.Text = slide == null || string.IsNullOrWhiteSpace(slide.linkText) ? "Saiba mais" : slide.linkText;
        linkButton.Visible = link != null;
        AccessibleName = headline + ". " + subtitle;
        PositionLink();
        Invalidate();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        PositionLink();
    }

    private void PositionLink()
    {
        if (linkButton == null) return;
        linkButton.MaximumSize = new Size(Math.Max(1, ClientSize.Width - 2 * Inset), 0);
        linkButton.Location = new Point(Inset, Math.Max(0, ClientSize.Height - Inset - linkButton.Height));
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        Rectangle bounds = ClientRectangle;
        if (bounds.Width == 0 || bounds.Height == 0) return;
        Bitmap picture = slideArtwork ?? artwork;
        float scale = Math.Max((float)bounds.Width / picture.Width, (float)bounds.Height / picture.Height);
        float width = picture.Width * scale;
        float height = picture.Height * scale;
        args.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
        args.Graphics.DrawImage(picture, (bounds.Width - width) / 2, (bounds.Height - height) / 2, width, height);
        Color clearCanvas = Color.FromArgb(0, LauncherTheme.Canvas);
        using (var shade = new LinearGradientBrush(bounds, clearCanvas,
            Color.FromArgb(250, LauncherTheme.Canvas), LinearGradientMode.Vertical))
            args.Graphics.FillRectangle(shade, bounds);

        int textWidth = bounds.Width - 2 * Inset;
        int bottom = bounds.Height - Inset - (link == null ? 0 : linkButton.Height + LogicalToDevice(14));
        if (textWidth <= 0 || bottom <= Inset) return;
        const TextFormatFlags wrap = TextFormatFlags.NoPadding | TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix;
        int available = bottom - Inset;
        int subtitleHeight = string.IsNullOrEmpty(subtitle) ? 0 : TextRenderer.MeasureText(args.Graphics, subtitle,
            LauncherTheme.Body, new Size(textWidth, available), wrap).Height;
        subtitleHeight = Math.Min(subtitleHeight, available / 2);
        int gap = subtitleHeight == 0 ? 0 : LogicalToDevice(12);
        int titleSize = Math.Min(LogicalToDevice(48), Math.Max(LogicalToDevice(24), textWidth / 9));
        int headlineHeight;
        while (true)
        {
            using (var measureFont = new Font("Segoe UI", titleSize, FontStyle.Bold, GraphicsUnit.Pixel))
                headlineHeight = TextRenderer.MeasureText(args.Graphics, headline, measureFont, new Size(textWidth, available), wrap).Height;
            if (headlineHeight + subtitleHeight + gap <= available || titleSize <= LogicalToDevice(20)) break;
            titleSize -= 2;
        }
        headlineHeight = Math.Min(headlineHeight, Math.Max(1, available - subtitleHeight - gap));
        int y = bottom - headlineHeight - subtitleHeight - gap;
        // A solid-to-transparent gradient under the text keeps custom artwork legible.
        var textArea = new Rectangle(0, Math.Max(0, y - Inset), bounds.Width, bounds.Height - Math.Max(0, y - Inset));
        using (var shade = new LinearGradientBrush(textArea, Color.FromArgb(0, LauncherTheme.Canvas),
            Color.FromArgb(245, LauncherTheme.Canvas), LinearGradientMode.Vertical))
            args.Graphics.FillRectangle(shade, textArea);
        using (var title = new Font("Segoe UI", titleSize, FontStyle.Bold, GraphicsUnit.Pixel))
            TextRenderer.DrawText(args.Graphics, headline, title, new Rectangle(Inset, y, textWidth, headlineHeight),
                LauncherTheme.Paper, wrap | TextFormatFlags.EndEllipsis);
        if (subtitleHeight > 0)
            TextRenderer.DrawText(args.Graphics, subtitle, LauncherTheme.Body,
                new Rectangle(Inset, y + headlineHeight + gap, textWidth, subtitleHeight), LauncherTheme.Paper, wrap | TextFormatFlags.EndEllipsis);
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
