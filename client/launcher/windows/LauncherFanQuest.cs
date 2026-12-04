using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const string TikTokProfile = "https://www.tiktok.com/@shurillo";
    private readonly Panel fanQuestPanel = new Panel { Dock = DockStyle.Fill };
    private readonly DataGridView fanQuestRequests = LauncherTheme.PlayerList("Jogador", "Perfil do TikTok");
    private readonly TextBox fanQuestApprovalCode = new TextBox { MaxLength = 36, AccessibleName = "Código recebido pelo TikTok" };
    private readonly Label fanQuestPageLabel = Caption("");
    private Button previousFanQuestPage, nextFanQuestPage;
    private int fanQuestPage;

    private async Task OpenFanQuest()
    {
        var state = await api.Send<FanQuestState>("GET", "fan-quest");
        using (var dialog = new Form { Text = "Fan-Tástico", StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(460, 345), FormBorderStyle = FormBorderStyle.FixedDialog,
            MinimizeBox = false, MaximizeBox = false, BackColor = LauncherTheme.Canvas, ForeColor = LauncherTheme.Paper })
        {
            var layout = SettingsCard(430);
            layout.Dock = DockStyle.Fill;
            var instructions = CardCopy("");
            instructions.MaximumSize = new Size(405, 0);
            var handle = new TextBox { MaxLength = 25, AccessibleName = "Seu usuário do TikTok" };
            var handleLabel = Caption("Seu @ no TikTok");
            var code = new TextBox { ReadOnly = true, AccessibleName = "Seu código de verificação" };
            var handleField = LauncherTheme.Field(handle, 350);
            var codeField = LauncherTheme.Field(code, 350);
            var generate = LauncherTheme.Button("Gerar código");
            var copy = Button("Copiar código", () => Clipboard.SetText(code.Text));
            var open = Button("Abrir @shurillo no TikTok", () =>
                Process.Start(new ProcessStartInfo(TikTokProfile) { UseShellExecute = true }));
            Action<FanQuestState> update = result =>
            {
                bool complete = result.status == "completed";
                bool pending = result.status == "pending";
                instructions.Text = complete ? "Missão concluída. Se o jogo estiver aberto, reabra-o para atualizar a lista de missões."
                    : "Siga @shurillo, informe seu @ e envie o código por mensagem direta ao perfil. Depois da confirmação, você recebe 50 Shiny no quintal.";
                handle.Text = result.handle ?? "";
                handleLabel.Visible = handleField.Visible = generate.Visible = open.Visible = !complete;
                codeField.Visible = copy.Visible = pending;
                code.Text = result.code ?? "";
                generate.Text = pending ? "Salvar outro @" : "Gerar código";
            };
            generate.Click += async delegate
            {
                generate.Enabled = false;
                try { update(await api.Send<FanQuestState>("PUT", "fan-quest", new { handle = handle.Text })); }
                catch (Exception error) { MessageBox.Show(dialog, error.Message, "Fan-Tástico", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
                finally { generate.Enabled = true; }
            };
            layout.Controls.AddRange(new Control[] { instructions, open, handleLabel, handleField, generate, codeField, copy });
            dialog.Controls.Add(layout);
            update(state);
            dialog.ShowDialog(this);
        }
    }

    private void BuildModerationFanQuest()
    {
        var toolbar = Flow(false);
        toolbar.Controls.Add(Caption("Verifique o seguidor e o código recebido no TikTok."));
        toolbar.Controls.Add(AsyncButton("Atualizar", () => LoadFanQuestRequests(fanQuestPage)));
        var actions = Flow(false);
        actions.Controls.Add(LauncherTheme.Field(fanQuestApprovalCode, 235));
        actions.Controls.Add(AsyncButton("Confirmar seguidor", ApproveSelectedFanQuest));
        previousFanQuestPage = AsyncButton("Anterior", () => LoadFanQuestRequests(fanQuestPage - 1));
        nextFanQuestPage = AsyncButton("Próxima", () => LoadFanQuestRequests(fanQuestPage + 1));
        actions.Controls.AddRange(new Control[] { previousFanQuestPage, fanQuestPageLabel, nextFanQuestPage });
        fanQuestRequests.SelectionChanged += delegate { fanQuestApprovalCode.Clear(); };
        fanQuestPanel.Controls.Add(Table(toolbar, fanQuestRequests, actions));
    }

    private async Task LoadFanQuestRequests(int page)
    {
        if (!Moderator || page < 1) return;
        var result = await api.Send<FanQuestRequestPage>("GET", "moderation/fan-quest?page=" + page);
        if (page > 1 && result.rows.Length == 0)
        {
            page--;
            result = await api.Send<FanQuestRequestPage>("GET", "moderation/fan-quest?page=" + page);
        }
        ShowModerationSurface(fanQuestPanel, ModerationSection.FanQuest);
        fanQuestPage = page;
        fanQuestPageLabel.Text = page.ToString();
        previousFanQuestPage.Enabled = page > 1;
        nextFanQuestPage.Enabled = result.hasMore;
        fanQuestRequests.Rows.Clear();
        foreach (var request in result.rows) AddRow(fanQuestRequests, request, request.player, "@" + request.handle);
        fanQuestRequests.ClearSelection();
        Note(result.rows.Length == 0 ? "Nenhuma verificação pendente." : "");
    }

    private async Task ApproveSelectedFanQuest()
    {
        var request = Selected<FanQuestRequest>(fanQuestRequests);
        Guid code;
        if (request == null || !Guid.TryParseExact(fanQuestApprovalCode.Text.Trim(), "D", out code))
        {
            Note("Selecione a solicitação e cole o código recebido pelo TikTok.", true);
            return;
        }
        if (!Confirm("@" + request.handle + " segue @shurillo e enviou este código?")) return;
        await api.Send<object>("POST", "moderation/fan-quest/" + request.id + "/approve", new { code = code.ToString("D") });
        await LoadFanQuestRequests(fanQuestPage);
        Note("Missão Fan-Tástico confirmada para " + request.player + ".");
    }
}

public sealed class FanQuestState
{
    public string status { get; set; }
    public string handle { get; set; }
    public string code { get; set; }
}

public sealed class FanQuestRequest
{
    public int id { get; set; }
    public string player { get; set; }
    public string handle { get; set; }
}

public sealed class FanQuestRequestPage
{
    public FanQuestRequest[] rows { get; set; }
    public bool hasMore { get; set; }
}
