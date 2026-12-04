using System;
using System.Drawing;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private readonly Panel attackHistoryTab = new Panel { Dock = DockStyle.Fill };
    private readonly DataGridView attackHistoryRows = LauncherTheme.PlayerList("Atacante", "Quintal atacado", "Início", "Recursos saqueados");
    private readonly Label attackPageLabel = Caption("");
    private Button attackNav, receivedAttacks, sentAttacks, attackPrevious, attackNext, attackDetails;
    private bool showSentAttacks;
    private int attackPage = 1;

    private void BuildAttackHistory()
    {
        var toolbar = Flow(false);
        receivedAttacks = AsyncButton("Recebidos", () => LoadAttackHistory(false, 1));
        sentAttacks = AsyncButton("Realizados", () => LoadAttackHistory(true, 1));
        toolbar.Controls.AddRange(new Control[] { receivedAttacks, sentAttacks,
            AsyncButton("Atualizar", () => LoadAttackHistory(showSentAttacks, attackPage)) });

        var actions = Flow(false);
        attackPrevious = AsyncButton("Anterior", () => LoadAttackHistory(showSentAttacks, attackPage - 1));
        attackNext = AsyncButton("Próxima", () => LoadAttackHistory(showSentAttacks, attackPage + 1));
        attackDetails = Button("Ver saque", ShowAttackDetails);
        actions.Controls.AddRange(new Control[] { attackPrevious, attackPageLabel, attackNext, attackDetails });

        attackHistoryRows.Columns[1].FillWeight = 155;
        attackHistoryRows.Columns[2].FillWeight = 115;
        attackHistoryRows.Columns[3].FillWeight = 130;
        attackHistoryRows.Columns[3].DefaultCellStyle.Alignment = DataGridViewContentAlignment.MiddleRight;
        attackHistoryRows.SelectionChanged += delegate { attackDetails.Enabled = Selected<LauncherAttack>(attackHistoryRows) != null; };
        attackHistoryRows.CellDoubleClick += delegate(object sender, DataGridViewCellEventArgs e)
        {
            if (e.RowIndex >= 0) ShowAttackDetails();
        };
        attackHistoryTab.Controls.Add(Table(toolbar, attackHistoryRows, actions));
        ClearAttackHistory();
    }

    private async Task LoadAttackHistory(bool sent, int page)
    {
        if (account == null || page < 1) return;
        string direction = sent ? "sent" : "received";
        var result = await api.Send<LauncherAttackPage>("GET", "attack-logs?direction=" + direction + "&page=" + page.ToString(CultureInfo.InvariantCulture));
        showSentAttacks = sent;
        attackPage = result.page;
        attackHistoryRows.Columns[0].HeaderText = sent ? "Defensor" : "Atacante";
        attackHistoryRows.Rows.Clear();
        foreach (var attack in result.attacks)
            AddRow(attackHistoryRows, attack, attack.opponent, AttackYard(attack), EventDate(attack.startedAt), AttackTotal(attack));
        attackHistoryRows.ClearSelection();
        attackPageLabel.Text = "Página " + attackPage;
        attackPrevious.Enabled = attackPage > 1;
        attackNext.Enabled = result.hasMore;
        LauncherTheme.Navigation(receivedAttacks, !sent);
        LauncherTheme.Navigation(sentAttacks, sent);
        Note(attackHistoryRows.Rows.Count != 0 ? "" : sent
            ? "Você ainda não tem ataques registrados contra outros jogadores."
            : "Nenhum ataque de outro jogador registrado contra seus quintais.");
    }

    private void ClearAttackHistory()
    {
        showSentAttacks = false;
        attackPage = 1;
        attackHistoryRows.Rows.Clear();
        attackHistoryRows.Columns[0].HeaderText = "Atacante";
        attackPageLabel.Text = "Página 1";
        attackPrevious.Enabled = attackNext.Enabled = attackDetails.Enabled = false;
        LauncherTheme.Navigation(receivedAttacks, true);
        LauncherTheme.Navigation(sentAttacks, false);
    }

    private static string AttackYard(LauncherAttack attack)
    {
        string yard = attack.yardType == "inferno" ? "Base do Inferno"
            : attack.yardType == "outpost" ? "Posto avançado" : "Quintal principal";
        return attack.x.HasValue && attack.y.HasValue ? yard + "  (" + attack.x + ", " + attack.y + ")" : yard;
    }

    private static string AttackTotal(LauncherAttack attack)
    {
        return attack.loot == null ? "Sem saque registrado"
            : decimal.Parse(attack.loot.total, CultureInfo.InvariantCulture).ToString("N0");
    }

    private void ShowAttackDetails()
    {
        var attack = Selected<LauncherAttack>(attackHistoryRows);
        if (attack == null) return;
        using (var dialog = EventDialog("Detalhes do ataque", 450, 315))
        {
            var content = Flow(true);
            content.Padding = new Padding(18);
            string participant = showSentAttacks ? "Defensor" : "Atacante";
            content.Controls.Add(CardTitle(attack.opponent));
            content.Controls.Add(Caption(participant + " · " + AttackYard(attack) + " · " + EventDate(attack.startedAt)));
            if (attack.loot == null) content.Controls.Add(Caption("Sem saque registrado"));
            else
            {
                string[] names = attack.yardType == "inferno" ? new[] { "Osso", "Carvão", "Enxofre", "Magma" }
                    : new[] { "Gravetos", "Pedras", "Massinha", "Gooleca" };
                content.Controls.Add(Caption("Total saqueado  " + AttackTotal(attack)));
                for (int i = 0; i < names.Length; i++)
                    content.Controls.Add(EventField(names[i], Caption(attack.loot.resources[i].ToString("N0"))));
            }
            var close = LauncherTheme.Button("Fechar");
            close.DialogResult = DialogResult.Cancel;
            dialog.AcceptButton = dialog.CancelButton = close;
            content.Controls.Add(close);
            dialog.Controls.Add(content);
            dialog.ShowDialog(this);
        }
    }
}

public sealed class LauncherAttackPage
{
    public int page { get; set; }
    public bool hasMore { get; set; }
    public LauncherAttack[] attacks { get; set; }
}

public sealed class LauncherAttack
{
    public string opponent { get; set; }
    public string yardType { get; set; }
    public int? x { get; set; }
    public int? y { get; set; }
    public long startedAt { get; set; }
    public LauncherAttackLoot loot { get; set; }
}

public sealed class LauncherAttackLoot
{
    public string total { get; set; }
    public long[] resources { get; set; }
}
