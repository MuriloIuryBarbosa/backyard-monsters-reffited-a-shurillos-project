using System;
using System.Drawing;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const string NewsManagementApi = "moderation/news";
    private readonly Panel newsManagement = new Panel { Dock = DockStyle.Fill, Visible = false };
    private readonly DataGridView newsManagementRows = LauncherTheme.PlayerList("Título", "Estado", "Atualizada em");
    private readonly Label newsManagementPage = Caption("");
    private Button manageNewsButton, newsPrevious, newsNext, editDraftButton, publishNewsButton, withdrawNewsButton;
    private int newsPage = 1;

    private void BuildNewsManagement()
    {
        var toolbar = Flow(false);
        toolbar.Controls.Add(AsyncButton("Voltar ao feed", async () => { ShowView(newsTab, newsNav); ShowNewsReader(); await LoadNews(); }));
        var create = AsyncButton("Nova notícia", () => EditNewsDraft(null));
        LauncherTheme.Primary(create);
        toolbar.Controls.Add(create);
        toolbar.Controls.Add(AsyncButton("Atualizar lista", () => OpenNewsManagement(newsPage)));

        var actions = Flow(false);
        newsPrevious = AsyncButton("Anterior", () => OpenNewsManagement(newsPage - 1));
        newsNext = AsyncButton("Próxima", () => OpenNewsManagement(newsPage + 1));
        editDraftButton = AsyncButton("Revisar rascunho", () => EditNewsDraft(Selected<ManagedNewsArticle>(newsManagementRows)));
        publishNewsButton = AsyncButton("Publicar", () => ChangeNewsVisibility(true));
        withdrawNewsButton = AsyncButton("Retirar do feed", () => ChangeNewsVisibility(false));
        actions.Controls.AddRange(new Control[] { newsPrevious, newsManagementPage, newsNext, editDraftButton, publishNewsButton, withdrawNewsButton });
        newsManagementRows.Columns[0].FillWeight = 220;
        newsManagementRows.SelectionChanged += delegate { UpdateNewsActions(); };
        newsManagement.Controls.Add(Table(toolbar, newsManagementRows, actions));
        newsTab.Controls.Add(newsManagement);
        UpdateNewsActions();
    }

    private void ShowNewsReader()
    {
        newsManagement.Visible = false;
        newsReader.Visible = true;
        newsReader.BringToFront();
        section.Text = "Notícias";
        unreadNews = 0;
        UpdateNotifications();
        Note("");
    }

    private async Task OpenNewsManagement(int page, string selectId = null)
    {
        if (!Moderator || page < 1) return;
        var requestApi = api;
        var data = await requestApi.Send<ManagedNewsPage>("GET", NewsManagementApi + "?page=" + page.ToString(CultureInfo.InvariantCulture));
        if (!UiActive || !Moderator || requestApi != api) return;
        newsPage = page;
        newsManagementRows.Rows.Clear();
        foreach (var article in data.articles ?? new ManagedNewsArticle[0])
        {
            AddRow(newsManagementRows, article, article.title, article.publishedOn == null ? "Rascunho" : "Publicada", EventDate(article.updatedAt));
        }
        newsManagementRows.ClearSelection();
        if (selectId != null)
        {
            foreach (DataGridViewRow row in newsManagementRows.Rows)
            {
                if (((ManagedNewsArticle)row.Tag).id != selectId) continue;
                newsManagementRows.CurrentCell = row.Cells[0];
                row.Selected = true;
                break;
            }
        }
        newsPrevious.Enabled = page > 1;
        newsNext.Enabled = data.hasMore;
        newsManagementPage.Text = "Página " + page;
        newsReader.Visible = false;
        if (currentView == modTab)
        {
            if (newsManagement.Parent != moderationContent) moderationContent.Controls.Add(newsManagement);
            ShowModerationSurface(newsManagement, ModerationSection.News);
        }
        else
        {
            if (newsManagement.Parent != newsTab) newsTab.Controls.Add(newsManagement);
            newsManagement.Visible = true;
            newsManagement.BringToFront();
            section.Text = "Gerenciar notícias";
        }
        UpdateNewsActions();
        Note(newsManagementRows.Rows.Count == 0 ? "Nenhum rascunho ou publicação nesta página." : "");
    }

    private void UpdateNewsActions()
    {
        var selected = Selected<ManagedNewsArticle>(newsManagementRows);
        bool draft = selected != null && selected.publishedOn == null;
        editDraftButton.Enabled = publishNewsButton.Enabled = draft;
        withdrawNewsButton.Enabled = selected != null && !draft;
    }

    private async Task EditNewsDraft(ManagedNewsArticle draft)
    {
        if (!Moderator || (draft != null && draft.publishedOn != null)) return;
        using (var dialog = EventDialog(draft == null ? "Nova notícia" : "Revisar rascunho", 616, 425))
        {
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(15), RowCount = 5, ColumnCount = 1 };
            foreach (int height in new[] { 27, 44, 27 }) layout.RowStyles.Add(new RowStyle(SizeType.Absolute, height));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 46));
            var title = new TextBox { AccessibleName = "Título", MaxLength = 120, Text = draft == null ? "" : draft.title };
            var titleField = LauncherTheme.Field(title, 556);
            titleField.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            var body = new TextBox { AccessibleName = "Texto da notícia", Dock = DockStyle.Fill, Multiline = true,
                MaxLength = 4000, ScrollBars = ScrollBars.Vertical, AcceptsReturn = true, BackColor = LauncherTheme.FieldFill,
                ForeColor = LauncherTheme.Paper, BorderStyle = BorderStyle.FixedSingle, Text = draft == null ? "" : draft.body };

            var save = LauncherTheme.Button("Salvar rascunho");
            save.DialogResult = DialogResult.OK;
            EventHandler validate = delegate { save.Enabled = !string.IsNullOrWhiteSpace(title.Text) && !string.IsNullOrWhiteSpace(body.Text); };
            title.TextChanged += validate;
            body.TextChanged += validate;
            validate(null, EventArgs.Empty);
            layout.Controls.Add(Caption("Título"), 0, 0);
            layout.Controls.Add(titleField, 0, 1);
            layout.Controls.Add(Caption("Texto da notícia"), 0, 2);
            layout.Controls.Add(body, 0, 3);
            layout.Controls.Add(EventDialogButtons(dialog, save), 0, 4);
            dialog.Controls.Add(layout);
            dialog.ActiveControl = title;
            if (dialog.ShowDialog(this) != DialogResult.OK) return;

            string titleText = title.Text.Trim(), bodyText = body.Text.Trim();
            var article = draft == null
                ? await api.Send<ManagedNewsArticle>("POST", NewsManagementApi, new { title = titleText, body = bodyText })
                : await api.Send<ManagedNewsArticle>("PATCH", NewsManagementApi + "/" + draft.id,
                    new { action = "edit", draft.revision, title = titleText, body = bodyText });
            await OpenNewsManagement(1, article.id);
        }
        Note("Rascunho salvo. Selecione Publicar para exibir a notícia aos jogadores.");
    }

    private async Task ChangeNewsVisibility(bool publish)
    {
        var article = Selected<ManagedNewsArticle>(newsManagementRows);
        if (!Moderator || article == null || publish != (article.publishedOn == null)) return;
        string question = publish ? "Publicar “" + article.title + "” no launcher dos jogadores?"
            : "Retirar “" + article.title + "” do feed e voltar o texto para rascunho?";
        if (!Confirm(question)) return;
        await api.Send<ManagedNewsArticle>("PATCH", NewsManagementApi + "/" + article.id,
            new { action = publish ? "publish" : "withdraw", article.revision });
        await OpenNewsManagement(1, article.id);
        Note(publish ? "Notícia publicada no feed dos jogadores." : "Notícia retirada do feed. O rascunho está disponível para edição.");
    }
}

public sealed class ManagedNewsPage
{
    public ManagedNewsArticle[] articles { get; set; }
    public bool hasMore { get; set; }
}

public sealed class ManagedNewsArticle
{
    public string id { get; set; }
    public string title { get; set; }
    public string body { get; set; }
    public string publishedOn { get; set; }
    public long updatedAt { get; set; }
    public int revision { get; set; }
}
