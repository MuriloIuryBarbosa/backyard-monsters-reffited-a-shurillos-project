using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private readonly Timer incomingFriendsTimer = new Timer { Interval = 15000 };
    private HashSet<int> pendingFriendRequests = new HashSet<int>();
    private AccountApi pollingFriendAccount;
    private Button incomingFriendsNotice;
    private long incomingFriendsRequest;
    private readonly Panel notificationsTab = new Panel { Dock = DockStyle.Fill };
    private Button notificationNav;
    private Label chatNotification, newsNotification, friendsNotification;
    private int unreadChat, unreadNews;
    private string latestChat, latestNews;
    private HashSet<string> knownNews;

    private Control BuildNotifications()
    {
        notificationNav = Button("Notificações", () => ShowView(notificationsTab, notificationNav));
        UtilityButton(notificationNav, NavigationIcon.Bell);
        UtilityButton(logoffButton, NavigationIcon.Logout);
        var roundedLogoff = logoffButton as RoundedLauncherButton;
        if (roundedLogoff != null) roundedLogoff.SetDangerStyle(true);
        logoffButton.Margin = Padding.Empty;
        var header = new TableLayoutPanel { Dock = DockStyle.Right, Width = 126, Padding = new Padding(10, 12, 0, 12),
            ColumnCount = 2, RowCount = 1, Margin = Padding.Empty };
        for (int i = 0; i < 2; i++) header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        header.Controls.Add(notificationNav, 0, 0);
        header.Controls.Add(logoffButton, 1, 0);
        var scroll = new Panel { Dock = DockStyle.Fill, BackColor = LauncherTheme.Surface, AutoScroll = true, Padding = new Padding(20) };
        var content = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 1, RowCount = 4, Margin = Padding.Empty };
        content.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        content.RowStyles.Add(new RowStyle(SizeType.Absolute, 52));
        for (int i = 0; i < 3; i++) content.RowStyles.Add(new RowStyle(SizeType.Absolute, 112));
        var tools = Flow(false);
        tools.Padding = Padding.Empty;
        tools.Controls.Add(Button("Marcar chat e notícias como lidos", () =>
        {
            unreadChat = unreadNews = 0;
            UpdateNotifications();
        }));
        content.Controls.Add(tools, 0, 0);
        chatNotification = AddNotificationCard(content, "Chat da comunidade", "Abrir chat", () => ShowView(chatTab, chatNav));
        newsNotification = AddNotificationCard(content, "Notícias", "Ler notícias", () => newsNav.PerformClick());
        friendsNotification = AddNotificationCard(content, "Pedidos de amizade", "Ver pedidos", async () => await Perform(() => OpenFriendsView(FriendView.Incoming)));
        scroll.Controls.Add(content);
        notificationsTab.Controls.Add(scroll);
        return header;
    }

    private Label AddNotificationCard(TableLayoutPanel content, string title, string action, Action open)
    {
        var card = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 2,
            BackColor = LauncherTheme.Rail, Padding = new Padding(16, 12, 16, 12), Margin = new Padding(0, 0, 0, 10) };
        card.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        card.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 142));
        card.RowStyles.Add(new RowStyle(SizeType.Absolute, 28));
        card.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var heading = Caption(title);
        heading.Font = LauncherTheme.Strong;
        heading.ForeColor = LauncherTheme.Paper;
        heading.Margin = Padding.Empty;
        card.Controls.Add(heading, 0, 0);
        var detail = Caption("");
        detail.AutoSize = false;
        detail.AutoEllipsis = true;
        detail.Dock = DockStyle.Fill;
        detail.Margin = Padding.Empty;
        detail.Font = LauncherTheme.Body;
        card.Controls.Add(detail, 0, 1);
        var openButton = Button(action, open);
        openButton.Anchor = AnchorStyles.Right;
        card.Controls.Add(openButton, 1, 0);
        card.SetRowSpan(openButton, 2);
        content.Controls.Add(card, 0, content.Controls.Count);
        return detail;
    }

    private void ResetNotifications()
    {
        unreadChat = unreadNews = 0;
        latestChat = latestNews = null;
        knownNews = null;
        UpdateNotifications();
    }

    private void UpdateNotifications()
    {
        int total = unreadChat + unreadNews + pendingFriendRequests.Count;
        UpdateNavigationBadge(notificationNav, total);
        UpdateNavigationBadge(chatNav, unreadChat);
        UpdateNavigationBadge(newsNav, unreadNews);
        UpdateNavigationBadge(friendsNav, pendingFriendRequests.Count);
        chatNotification.Text = unreadChat == 0 ? "Nenhuma mensagem nova." : unreadChat + (unreadChat == 1 ? " mensagem nova\n" : " mensagens novas\n") + latestChat;
        newsNotification.Text = unreadNews == 0 ? "Nenhuma notícia nova." : unreadNews + (unreadNews == 1 ? " publicação nova\n" : " publicações novas\n") + latestNews;
        int requests = pendingFriendRequests.Count;
        friendsNotification.Text = requests == 0 ? "Nenhum pedido pendente." : requests + (requests == 1 ? " pedido aguardando resposta." : " pedidos aguardando resposta.");
    }

    private void ClearChatNotification()
    {
        unreadChat = 0;
        UpdateNotifications();
    }

    private void ObserveChat(CommunityChatMessage[] messages, bool initial)
    {
        if (initial || messages.Length == 0 || (currentView == chatTab && WindowState != FormWindowState.Minimized && ContainsFocus)) return;
        foreach (var message in messages)
        {
            if (message.userId == account.id) continue;
            unreadChat++;
            latestChat = message.username + ": " + message.text;
        }
        UpdateNotifications();
    }

    private void ObserveNews(NewsArticle[] articles)
    {
        var keys = new HashSet<string>(articles.Select(article => article.publishedOn + "\n" + article.title + "\n" + article.body));
        if (currentView == newsTab && newsReader.Visible && WindowState != FormWindowState.Minimized && ContainsFocus) unreadNews = 0;
        else if (knownNews != null)
        {
            var added = keys.Except(knownNews).ToArray();
            unreadNews += added.Length;
            if (added.Length > 0) latestNews = articles.First(article => added.Contains(article.publishedOn + "\n" + article.title + "\n" + article.body)).title;
        }
        knownNews = keys;
        UpdateNotifications();
    }

    private Control BuildIncomingFriendsNotice()
    {
        incomingFriendsNotice = AsyncButton("Pedidos de amizade", () => OpenFriendsView(FriendView.Incoming));
        UtilityButton(incomingFriendsNotice, NavigationIcon.Friends);
        incomingFriendsNotice.Margin = Padding.Empty;
        var container = new Panel { Dock = DockStyle.Right, Width = 76, Padding = new Padding(0, 3, 24, 3), Visible = false };
        container.Controls.Add(incomingFriendsNotice);
        incomingFriendsTimer.Tick += PollIncomingRequests;
        return container;
    }

    private void SetFriendNotifications(bool signedIn)
    {
        incomingFriendsRequest++;
        pendingFriendRequests.Clear();
        UpdateIncomingFriendsNotice();
        if (signedIn)
        {
            incomingFriendsTimer.Start();
            PollIncomingRequests(this, EventArgs.Empty);
        }
        else incomingFriendsTimer.Stop();
    }

    private async void PollIncomingRequests(object sender, EventArgs e)
    {
        if (account == null || pollingFriendAccount == api || (busy && sender == incomingFriendsTimer)) return;
        var requestApi = api;
        pollingFriendAccount = requestApi;
        try { await ReadIncomingRequests(true); }
        catch (Exception) { /* Keep the last confirmed count and retry at the next tick. */ }
        finally { if (pollingFriendAccount == requestApi) pollingFriendAccount = null; }
    }

    private async Task<FriendPlayer[]> ReadIncomingRequests(bool refreshVisibleList)
    {
        var requestApi = api;
        long request = ++incomingFriendsRequest;
        var result = await requestApi.Send<FriendList>("GET", "friends/incoming");
        if (IsDisposed || account == null || requestApi != api || request != incomingFriendsRequest) return null;

        var entries = result.incoming ?? new FriendPlayer[0];
        var pending = new HashSet<int>();
        foreach (FriendPlayer entry in entries)
            if (entry.request_id.HasValue) pending.Add(entry.request_id.Value);
        pendingFriendRequests = pending;
        UpdateIncomingFriendsNotice();
        if (refreshVisibleList && !busy && currentView == friendsTab &&
            (FriendView)friendGroup.SelectedIndex == FriendView.Incoming && InboxRowsDiffer(pending))
            RenderFriends(entries, FriendView.Incoming);
        return entries;
    }

    private bool InboxRowsDiffer(HashSet<int> pending)
    {
        if (friendRows.Rows.Count != pending.Count) return true;
        foreach (DataGridViewRow row in friendRows.Rows)
        {
            var player = (FriendPlayer)row.Tag;
            if (player == null || !player.request_id.HasValue || !pending.Contains(player.request_id.Value))
                return true;
        }
        return false;
    }

    private void UpdateIncomingFriendsNotice()
    {
        int count = pendingFriendRequests.Count;
        UpdateNavigationBadge(incomingFriendsNotice, count);
        incomingFriendsNotice.Parent.Visible = account != null && count != 0;
        UpdateNotifications();
    }
}
