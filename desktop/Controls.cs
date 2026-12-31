// The look of the window: colors and type from the phone app (mobile/utils/theme.ts), and the few controls it needs.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class Look
{
    public static readonly Color Back = Hex(0x0B0D12), Card = Hex(0x141821), Raised = Hex(0x252932), Hover = Hex(0x30343E);
    public static readonly Color Ink = Hex(0xECEDEF), Dim = Hex(0xA3A6AD), Track = Hex(0x4A4D55), Line = Hex(0x1E2026);
    public static readonly Color OnLight = Hex(0x14161A), Mint = Hex(0x00E5A8), Nickel = Hex(0x74767C), Danger = Hex(0xF08A84);

    static readonly List<PrivateFontCollection> Loaded = new List<PrivateFontCollection>(); // a font dies with its collection
    static readonly float Dpi = ReadDpi();
    public static readonly Font Title = Load("IBMPlexSans_500Medium.ttf", "Segoe UI", 22), Medium = Load("IBMPlexSans_500Medium.ttf", "Segoe UI", 14);
    public static readonly Font Body = Load("IBMPlexSans_400Regular.ttf", "Segoe UI", 14), Small = Load("IBMPlexSans_400Regular.ttf", "Segoe UI", 13);
    public static readonly Font Mono = Load("IBMPlexMono_400Regular.ttf", "Consolas", 14), Log = Load("IBMPlexMono_400Regular.ttf", "Consolas", 12);

    static Color Hex(int rgb) { return Color.FromArgb(255, Color.FromArgb(rgb)); }

    static float ReadDpi()
    {
        using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) return g.DpiX / 96;
    }

    /// Every size in the window is written for a 100% display and goes through here.
    public static int Px(float size) { return (int)Math.Round(size * Dpi); }

    static Font Load(string file, string fallback, float size)
    {
        string path = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "fonts", file);
        try
        {
            // Labels draw with GDI and custom controls measure with GDI+, and each keeps its own list of fonts.
            AddFontResourceEx(path, 0x10, IntPtr.Zero);
            var own = new PrivateFontCollection();
            own.AddFontFile(path);
            Loaded.Add(own);
            return new Font(own.Families[0], size * Dpi, GraphicsUnit.Pixel);
        }
        catch (Exception) { return new Font(fallback, size * Dpi, GraphicsUnit.Pixel); }
    }

    public static void Round(Graphics g, Rectangle r, float radius, Color fill, Color border)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        float d = Math.Min(Px(radius) * 2, r.Height - 1);
        using (var path = new GraphicsPath())
        {
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d - 1, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d - 1, r.Bottom - d - 1, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d - 1, d, d, 90, 90);
            path.CloseFigure();
            using (var brush = new SolidBrush(fill)) g.FillPath(brush, path);
            using (var pen = new Pen(border)) g.DrawPath(pen, path);
        }
    }

    public static void DarkFrame(Form form)
    {
        int on = 1;
        DwmSetWindowAttribute(form.Handle, 20, ref on, 4); // older Windows 10 builds ignore it
    }

    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
    static extern int AddFontResourceEx(string file, uint flags, IntPtr reserved);
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
    public static extern int SetWindowTheme(IntPtr window, string name, string ids);
}

/// A label whose text starts exactly at its left edge, so it lines up with everything else.
class Words : Label
{
    protected override void OnPaint(PaintEventArgs e)
    {
        TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis;
        if (TextAlign == ContentAlignment.TopLeft) flags |= TextFormatFlags.WordBreak;
        else flags |= TextFormatFlags.VerticalCenter;
        if (TextAlign == ContentAlignment.MiddleRight) flags |= TextFormatFlags.Right;
        TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, ForeColor, flags);
    }
}

class FlatButton : Button
{
    bool primary, over;
    public bool Primary { get { return primary; } set { primary = value; Invalidate(); } }

    public FlatButton() { Font = Look.Medium; Cursor = Cursors.Hand; }

    protected override void OnMouseEnter(EventArgs e) { over = true; base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { over = false; base.OnMouseLeave(e); }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent.BackColor);
        Color fill = primary ? (over ? Color.White : Look.Ink) : over && Enabled ? Look.Hover : Look.Raised;
        bool ring = Focused && ShowFocusCues;
        Look.Round(e.Graphics, ClientRectangle, 8, fill, ring ? Look.Ink : fill);
        if (ring && primary) Look.Round(e.Graphics, Rectangle.Inflate(ClientRectangle, -Look.Px(3), -Look.Px(3)), 5, fill, Look.OnLight);
        TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle,
            !Enabled ? Look.Track : primary ? Look.OnLight : Look.Ink,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }
}

/// A whole row that switches: its label on the left, the switch on the right.
class Toggle : CheckBox
{
    public Toggle() { Font = Look.Body; Cursor = Cursors.Hand; AutoSize = false; }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(Parent.BackColor);
        TextRenderer.DrawText(g, Text, Font, ClientRectangle, Look.Ink, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        int w = Look.Px(36), h = Look.Px(20), gap = Look.Px(3), knob = h - 2 * gap;
        var track = new Rectangle(Width - w - 1, (Height - h) / 2, w, h);
        Color fill = Checked ? Look.Ink : Look.Raised;
        Look.Round(g, track, 10, fill, Focused && ShowFocusCues ? Look.Dim : Checked ? fill : Look.Track);
        using (var brush = new SolidBrush(Checked ? Look.OnLight : Look.Dim))
            g.FillEllipse(brush, Checked ? track.Right - gap - knob - 1 : track.X + gap, track.Y + gap, knob - 1, knob - 1);
    }
}

/// One half of a two-way choice. The two share a parent, so choosing one clears the other.
class Choice : RadioButton
{
    public Choice() { Appearance = Appearance.Button; Font = Look.Small; Cursor = Cursors.Hand; }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent.BackColor);
        Color fill = Checked ? Look.Raised : Parent.BackColor;
        Look.Round(e.Graphics, ClientRectangle, 8, fill, Focused && ShowFocusCues ? Look.Ink : fill);
        TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, Checked ? Look.Ink : Look.Dim,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }
}

class Card : Panel
{
    public Card() { DoubleBuffered = true; ResizeRedraw = true; BackColor = Look.Card; }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Parent.BackColor);
        Look.Round(e.Graphics, ClientRectangle, 12, BackColor, BackColor);
        using (var pen = new Pen(Look.Raised)) e.Graphics.DrawLine(pen, Look.Px(16), Look.Px(56), Width - Look.Px(17), Look.Px(56));
    }
}

class ProgressLine : Control
{
    int value;
    public int Value { get { return value; } set { this.value = value; AccessibleDescription = value + "%"; Invalidate(); } }

    public ProgressLine() { DoubleBuffered = true; AccessibleRole = AccessibleRole.ProgressBar; AccessibleName = "Import progress"; }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Look.Raised);
        using (var brush = new SolidBrush(Look.Ink)) e.Graphics.FillRectangle(brush, 0, 0, Width * value / 100, Height);
    }
}

/// Four bass strings at the thicknesses the phone app draws. The low one is plucked and stays lit while phones can connect.
class Strings : Control
{
    const int PluckMs = 900;
    readonly Timer timer = new Timer { Interval = 16 };
    int startedAt;
    bool lit;

    public Strings()
    {
        DoubleBuffered = ResizeRedraw = true;
        BackColor = Look.Card;
        timer.Tick += delegate
        {
            if (Environment.TickCount - startedAt > PluckMs) timer.Stop();
            Invalidate();
        };
    }

    public bool Lit
    {
        set
        {
            if (value && !lit && SystemInformation.UIEffectsEnabled) { startedAt = Environment.TickCount; timer.Start(); }
            lit = value;
            Invalidate();
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        for (int i = 0; i < 4; i++)
        {
            float y = Look.Px(20 + i * 16), swing = 0;
            if (i == 3 && timer.Enabled)
            {
                float t = (Environment.TickCount - startedAt) / 1000f;
                swing = Look.Px(7) * (float)(Math.Exp(-5 * t) * Math.Sin(2 * Math.PI * 14 * t));
            }
            using (var pen = new Pen(i == 3 && lit ? Look.Mint : Look.Nickel, Look.Px(10 + i * 11) / 10f))
                g.DrawCurve(pen, new[] { new PointF(-9, y), new PointF(Width / 2f, y + swing), new PointF(Width + 9, y) });
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) timer.Dispose();
        base.Dispose(disposing);
    }
}
