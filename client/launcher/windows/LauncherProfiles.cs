using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private Task ViewSelectedFriendProfile()
    {
        var player = Selected<FriendPlayer>(friendRows);
        return ViewPlayerProfile(player == null ? 0 : player.user_id);
    }

    private Task ViewSelectedRankingProfile()
    {
        var player = Selected<RankedPlayer>(rankedPlayers);
        return ViewPlayerProfile(player == null ? 0 : player.id);
    }

    private Task ViewSelectedModerationProfile()
    {
        if (!Moderator) return Task.FromResult(0);
        var player = Selected<ModeratedPlayer>(playerRows);
        if (player == null || player.archived || player.banned)
        {
            Note("Selecione uma conta ativa para abrir o perfil.", true);
            return Task.FromResult(0);
        }
        return ViewPlayerProfile(player.id);
    }

    private async Task ViewPlayerProfile(int id)
    {
        if (id <= 0)
        {
            Note("Selecione um jogador para abrir o perfil.", true);
            return;
        }
        rankingProfiles.Remove(id);
        var profile = await api.Send<LauncherPlayerProfile>("GET", "profiles/" + id);
        if (IsDisposed) return;
        string relation = profile.relation;
        await ShowPlayerProfile(profile);
        if (!IsDisposed && currentView == friendsTab && relation != profile.relation) await LoadFriends();
    }

    private async Task ShowPlayerProfile(LauncherPlayerProfile profile)
    {
        var missionImages = new Dictionary<string, Image>();
        using (var stream = typeof(LauncherForm).Assembly.GetManifestResourceStream("mission-assets.zip"))
        using (var assets = new ZipArchive(stream, ZipArchiveMode.Read))
        using (var hints = new ToolTip())
        using (var dialog = new Form
        {
            Text = "Perfil · " + profile.username,
            StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(810, 540),
            MinimumSize = new Size(540, 390),
            BackColor = LauncherTheme.Canvas,
            ForeColor = LauncherTheme.Paper,
            Font = LauncherTheme.Body,
            ShowInTaskbar = false,
            MinimizeBox = false,
        })
        {
            var catalog = new JavaScriptSerializer().Deserialize<MissionCatalog>(ReadCatalog(assets));
            var missions = profile.missions ?? new PlayerMission[0];
            var catalogEntries = catalog.missions.ToDictionary(item => item.region + "/" + item.id);
            var display = missions.OrderBy(item => item.region == "surface" ? 0 : 1)
                .ThenBy(item => catalogEntries.ContainsKey(item.region + "/" + item.id)
                    ? Array.IndexOf(catalog.missions, catalogEntries[item.region + "/" + item.id])
                    : int.MaxValue);

            var header = Flow(true);
            header.Dock = DockStyle.Top;
            header.AutoSize = true;
            header.Padding = new Padding(22, 18, 16, 8);
            var title = CardTitle(profile.username);
            title.ForeColor = LauncherTheme.Accent;
            header.Controls.Add(title);
            string role = profile.moderator ? "Moderador" : "Jogador";
            header.Controls.Add(Caption(profile.level.HasValue ? role + "  ·  Nível " + profile.level.Value : role + "  ·  Sem quintal"));
            Task friendRequest = null;
            switch (profile.relation)
            {
                case "none":
                    var addFriend = LauncherTheme.Button("Adicionar como amigo");
                    LauncherTheme.Primary(addFriend);
                    addFriend.Click += delegate { friendRequest = RequestProfileFriendship(profile, dialog, addFriend); };
                    header.Controls.Add(addFriend);
                    break;
                case "friends":
                    header.Controls.Add(Caption("Amigos"));
                    break;
                case "pending_incoming":
                    header.Controls.Add(Caption("Pedido recebido"));
                    break;
                case "pending_outgoing":
                    header.Controls.Add(Caption("Pedido enviado"));
                    break;
            }
            header.Controls.Add(BuildProfileLocation(profile));
            if (profile.location != null && profile.location.sameWorld == false)
                header.Controls.Add(Caption("Este quintal fica fora do seu mapa atual."));
            header.Controls.Add(CardTitle(missions.Length == 1 ? "1 missão concluída" : missions.Length + " missões concluídas"));

            var grid = Flow(false);
            grid.WrapContents = true;
            grid.AutoScroll = true;
            grid.Padding = new Padding(22, 0, 18, 12);
            dialog.Controls.Add(grid);
            dialog.Controls.Add(header);
            if (missions.Length == 0) grid.Controls.Add(Caption("Nenhuma missão concluída."));

            try
            {
                foreach (var mission in display)
                {
                    MissionArtwork artwork;
                    catalogEntries.TryGetValue(mission.region + "/" + mission.id, out artwork);
                    string name = artwork == null ? "Missão " + mission.id : artwork.title;
                    string imageName = artwork == null ? catalog.fallbackImage : artwork.image;
                    Image image;
                    if (!missionImages.TryGetValue(imageName, out image))
                    {
                        image = ReadMissionImage(assets, imageName);
                        missionImages.Add(imageName, image);
                    }
                    grid.Controls.Add(MissionTile(image, name, mission, hints));
                }
                LauncherTheme.StyleCaption(dialog.Handle);
                dialog.ShowDialog(this);
                if (friendRequest != null) await friendRequest;
            }
            finally
            {
                foreach (var image in missionImages.Values) image.Dispose();
            }
        }
    }

    private async Task RequestProfileFriendship(LauncherPlayerProfile profile, Form dialog, Button button)
    {
        button.Enabled = false;
        button.Text = "Enviando pedido…";
        try
        {
            var result = await api.Send<ProfileFriendRequestResponse>("POST", "friends/request", new { userid = profile.id });
            bool accepted = result.status == "accepted";
            profile.relation = accepted ? "friends" : "pending_outgoing";
            button.Text = accepted ? "Amigos" : "Pedido enviado";
        }
        catch (Exception error)
        {
            button.Text = "Adicionar como amigo";
            button.Enabled = true;
            string message = error is AccountApiException ? error.Message : "Não foi possível enviar o pedido. Tente novamente.";
            if (dialog.Visible) MessageBox.Show(dialog, message, "Pedido de amizade", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            else Note(message, true);
        }
    }

    private static Control BuildProfileLocation(LauncherPlayerProfile profile)
    {
        var row = Flow(false);
        row.Dock = DockStyle.None;
        row.AutoSize = true;
        row.Padding = Padding.Empty;
        row.Margin = new Padding(0, 0, 0, 12);
        var location = profile.location;
        if (location == null)
        {
            string text = !profile.level.HasValue ? "O jogador ainda precisa criar o quintal." :
                profile.locationShared ? "O quintal ainda está sem coordenadas no mapa mundial." :
                "As coordenadas do quintal são compartilhadas com amigos.";
            row.Controls.Add(Caption(text));
            return row;
        }

        string coordinates = location.x + ", " + location.y;
        string world = string.IsNullOrWhiteSpace(location.world) ? "" : "  ·  " + location.world;
        row.Controls.Add(Caption("Mapa " + location.mapVersion + world + "  ·  X " + location.x + "  Y " + location.y));
        var copy = LauncherTheme.Button("Copiar coordenadas");
        copy.Click += delegate
        {
            try { Clipboard.SetText(coordinates); copy.Text = "Coordenadas copiadas"; }
            catch (System.Runtime.InteropServices.ExternalException) { copy.Text = "Tentar copiar novamente"; }
        };
        row.Controls.Add(copy);
        return row;
    }

    private static Control MissionTile(Image image, string name, PlayerMission mission, ToolTip hints)
    {
        string region = mission.region == "inferno" ? "Inferno" : "Superfície";
        string reward = mission.claimed ? "Recompensa coletada" : "Recompensa disponível";
        var tile = new TableLayoutPanel
        {
            Width = 150, Height = 130, ColumnCount = 1, RowCount = 3,
            BackColor = LauncherTheme.Surface, Padding = new Padding(8),
            Margin = new Padding(0, 0, 10, 10), AccessibleName = name + " · " + region + " · " + reward,
        };
        tile.RowStyles.Add(new RowStyle(SizeType.Absolute, 57));
        tile.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        tile.RowStyles.Add(new RowStyle(SizeType.Absolute, 18));
        var icon = new PictureBox { Image = image, SizeMode = PictureBoxSizeMode.Zoom, Dock = DockStyle.Fill, Margin = Padding.Empty };
        var title = new Label
        {
            Text = name, Font = LauncherTheme.Small, ForeColor = LauncherTheme.Paper,
            Dock = DockStyle.Fill, AutoEllipsis = true, TextAlign = ContentAlignment.MiddleCenter,
        };
        var state = new Label
        {
            Text = mission.claimed ? region + " · Coletada" : region + " · A coletar",
            Font = LauncherTheme.Small, ForeColor = LauncherTheme.Accent, Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter,
        };
        tile.Controls.Add(icon, 0, 0);
        tile.Controls.Add(title, 0, 1);
        tile.Controls.Add(state, 0, 2);
        foreach (Control control in tile.Controls) hints.SetToolTip(control, tile.AccessibleName);
        return tile;
    }

    private static string ReadCatalog(ZipArchive assets)
    {
        using (var reader = new StreamReader(assets.GetEntry("catalog.json").Open())) return reader.ReadToEnd();
    }

    private static Image ReadMissionImage(ZipArchive assets, string entry)
    {
        using (var input = assets.GetEntry(entry).Open())
        using (var buffer = new MemoryStream())
        {
            input.CopyTo(buffer);
            buffer.Position = 0;
            using (var source = Image.FromStream(buffer))
            {
                var thumbnail = new Bitmap(64, 64);
                double scale = Math.Min(64.0 / source.Width, 64.0 / source.Height);
                int width = Math.Max(1, (int)(source.Width * scale));
                int height = Math.Max(1, (int)(source.Height * scale));
                using (var graphics = Graphics.FromImage(thumbnail))
                    graphics.DrawImage(source, (64 - width) / 2, (64 - height) / 2, width, height);
                return thumbnail;
            }
        }
    }
}

public sealed class LauncherPlayerProfile
{
    public int id { get; set; }
    public string username { get; set; }
    public bool moderator { get; set; }
    public int? level { get; set; }
    public string relation { get; set; }
    public PlayerMission[] missions { get; set; }
    public bool locationShared { get; set; }
    public PlayerMapLocation location { get; set; }
}

public sealed class ProfileFriendRequestResponse
{
    public string status { get; set; }
}

public sealed class PlayerMission
{
    public string id { get; set; }
    public string region { get; set; }
    public bool claimed { get; set; }
}

public sealed class PlayerMapLocation
{
    public int mapVersion { get; set; }
    public string world { get; set; }
    public int x { get; set; }
    public int y { get; set; }
    public bool? sameWorld { get; set; }
}

public sealed class MissionCatalog
{
    public string fallbackImage { get; set; }
    public MissionArtwork[] missions { get; set; }
}

public sealed class MissionArtwork
{
    public string id { get; set; }
    public string region { get; set; }
    public string title { get; set; }
    public string image { get; set; }
}
