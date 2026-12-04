using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private readonly Timer incomingFriendsTimer = new Timer { Interval = 15000 };
    private HashSet<int> pendingFriendRequests = new HashSet<int>();
    private AccountApi pollingFriendAccount;
    private Button incomingFriendsNotice;
    private long incomingFriendsRequest;

    private Control BuildIncomingFriendsNotice()
    {
        incomingFriendsNotice = AsyncButton("", () => OpenFriendsView(FriendView.Incoming));
        LauncherTheme.Primary(incomingFriendsNotice);
        incomingFriendsNotice.Dock = DockStyle.Fill;
        incomingFriendsNotice.AutoSize = false;
        var container = new Panel { Dock = DockStyle.Right, Width = 246, Padding = new Padding(0, 3, 24, 3), Visible = false };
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
        friendsNav.Text = count == 0 ? "Amigos" : "Amigos (" + count + ")";
        incomingFriendsNotice.Text = count == 1 ? "1 pedido de amizade recebido" : count + " pedidos de amizade recebidos";
        incomingFriendsNotice.Parent.Visible = account != null && count != 0;
    }
}
