using System;
using System.Collections.Generic;
using System.Drawing;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const int ChatHistorySize = 200;
    private readonly Panel chatTab = new Panel { Dock = DockStyle.Fill };
    private readonly RichTextBox chatLog = new RichTextBox
    {
        Dock = DockStyle.Fill, ReadOnly = true, DetectUrls = false, AccessibleName = "Mensagens do chat",
        BackColor = LauncherTheme.Surface, ForeColor = LauncherTheme.Paper, ScrollBars = RichTextBoxScrollBars.Vertical,
    };
    private readonly TextBox chatInput = new TextBox { AccessibleName = "Mensagem", MaxLength = 200, Dock = DockStyle.Fill };
    private readonly Label chatStatus = Caption("");
    private readonly Queue<int> chatMessageLengths = new Queue<int>();
    private Button chatNav;
    private Button chatSend;
    private CancellationTokenSource chatReader;
    private string chatCursor;
    private string chatDraft;
    private Guid chatOperationId;
    private bool chatSending;

    private void BuildChat()
    {
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3 };
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        var composer = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, RowCount = 2 };
        composer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        composer.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        composer.Controls.Add(Caption("Mensagem"), 0, 0);
        var inputField = LauncherTheme.Field(chatInput, 320);
        inputField.Dock = DockStyle.Fill;
        chatSend = LauncherTheme.Button("Enviar");
        LauncherTheme.Primary(chatSend);
        chatSend.Click += async delegate { await SendChat(); };
        chatInput.KeyDown += async delegate(object sender, KeyEventArgs args)
        {
            if (args.KeyCode != Keys.Enter) return;
            args.SuppressKeyPress = true;
            await SendChat();
        };
        composer.Controls.Add(inputField, 0, 1);
        composer.Controls.Add(chatSend, 1, 1);
        layout.Controls.Add(chatStatus, 0, 0);
        layout.Controls.Add(chatLog, 0, 1);
        layout.Controls.Add(composer, 0, 2);
        chatTab.Controls.Add(layout);
    }

    private void StartChat()
    {
        if (!UiActive || account == null || chatReader != null) return;
        chatReader = CancellationTokenSource.CreateLinkedTokenSource(closing.Token);
        chatStatus.Text = "Conectando ao chat…";
        chatSend.Enabled = chatCursor != null && !chatSending;
        ReceiveChat(chatReader);
    }

    private void StopChat()
    {
        var reader = chatReader;
        chatReader = null;
        chatSending = false;
        if (reader != null) reader.Cancel();
    }

    private void ResetChat()
    {
        StopChat();
        chatCursor = chatDraft = null;
        chatInput.Clear();
        chatLog.Clear();
        chatMessageLengths.Clear();
    }

    private async void ReceiveChat(CancellationTokenSource reader)
    {
        var cancellation = reader.Token;
        int retry = 1000;
        try
        {
            while (UiActive && chatReader == reader && !cancellation.IsCancellationRequested)
            {
                try
                {
                    string path = chatCursor == null ? "chat" : "chat?after=" + Uri.EscapeDataString(chatCursor);
                    var result = await api.Send<CommunityChatPage>("GET", path, cancellation: cancellation);
                    if (!UiActive || chatReader != reader || cancellation.IsCancellationRequested) return;
                    bool initial = chatCursor == null;
                    chatCursor = result.cursor;
                    AppendChatMessages(result.messages);
                    ObserveChat(result.messages, initial);
                    chatStatus.Text = chatMessageLengths.Count == 0 ? "Nenhuma mensagem ainda." : "Conectado";
                    chatSend.Enabled = !chatSending;
                    retry = 1000;
                    continue;
                }
                catch (Exception error)
                {
                    if (!UiActive || chatReader != reader || cancellation.IsCancellationRequested) return;
                    var accountError = error as AccountApiException;
                    if (accountError != null && accountError.Status == HttpStatusCode.Unauthorized)
                    {
                        SetAccount(null);
                        Note(accountError.Message, true);
                        return;
                    }
                    chatStatus.Text = "Reconectando ao chat…";
                }
                await Task.Delay(retry, cancellation);
                retry = Math.Min(retry * 2, 8000);
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception error)
        {
            if (UiActive && chatReader == reader)
            {
                LauncherDiagnostics.Record(error);
                chatStatus.Text = "Não foi possível conectar ao chat.";
            }
        }
        finally
        {
            if (chatReader == reader)
            {
                chatReader = null;
                chatSending = false;
                if (UiActive) chatSend.Enabled = false;
            }
            reader.Dispose();
        }
    }

    private async Task SendChat()
    {
        if (!UiActive || !chatSend.Enabled || chatReader == null) return;
        string message = chatInput.Text.Trim();
        if (message.Length == 0) return;
        if (chatDraft != message)
        {
            chatDraft = message;
            chatOperationId = Guid.NewGuid();
        }

        var reader = chatReader;
        var cancellation = reader.Token;
        chatSending = true;
        chatSend.Enabled = false;
        try
        {
            await api.Send<object>("POST", "chat", new { message, operationId = chatOperationId.ToString() }, cancellation);
            if (!UiActive || chatReader != reader || cancellation.IsCancellationRequested) return;
            if (chatInput.Text.Trim() == message) chatInput.Clear();
            chatDraft = null;
            chatInput.Focus();
            Note("");
        }
        catch (AccountApiException error)
        {
            if (!UiActive || chatReader != reader || cancellation.IsCancellationRequested) return;
            if (error.Status == HttpStatusCode.Unauthorized) SetAccount(null);
            Note(error.Message, true);
        }
        catch (Exception)
        {
            if (UiActive && chatReader == reader && !cancellation.IsCancellationRequested)
                Note("Não foi possível confirmar o envio. Tente novamente.", true);
        }
        finally
        {
            if (chatReader == reader)
            {
                chatSending = false;
                if (UiActive) chatSend.Enabled = chatCursor != null;
            }
        }
    }

    private void AppendChatMessages(CommunityChatMessage[] messages)
    {
        if (messages.Length == 0) return;
        int selected = chatLog.SelectionStart;
        int selectedLength = chatLog.SelectionLength;
        bool follow = selectedLength == 0 && (chatLog.TextLength == 0 ||
            chatLog.GetPositionFromCharIndex(chatLog.TextLength - 1).Y < chatLog.ClientSize.Height);
        foreach (var message in messages)
        {
            int start = chatLog.TextLength;
            string time = DateTimeOffset.FromUnixTimeMilliseconds(message.sentAt).LocalDateTime.ToString("HH:mm");
            chatLog.SelectionStart = start;
            chatLog.SelectionColor = LauncherTheme.Muted;
            chatLog.AppendText(time + "  ");
            chatLog.SelectionColor = LauncherTheme.Paper;
            chatLog.AppendText(message.username);
            if (message.role == "admin" || message.role == "moderator")
            {
                chatLog.SelectionColor = message.role == "admin" ? Color.FromArgb(247, 199, 124) : LauncherTheme.Accent;
                chatLog.AppendText(message.role == "admin" ? "  [Administração]" : "  [Moderação]");
            }
            chatLog.SelectionColor = LauncherTheme.Paper;
            chatLog.AppendText("\n" + message.text + "\n\n");
            chatMessageLengths.Enqueue(chatLog.TextLength - start);
        }

        int trim = 0;
        while (chatMessageLengths.Count > ChatHistorySize) trim += chatMessageLengths.Dequeue();
        if (trim > 0)
        {
            chatLog.Select(0, trim);
            chatLog.SelectedText = "";
        }
        chatLog.Select(follow ? chatLog.TextLength : Math.Max(0, selected - trim), follow ? 0 : selectedLength);
        if (follow) chatLog.ScrollToCaret();
    }
}

public sealed class CommunityChatPage
{
    public string cursor { get; set; }
    public CommunityChatMessage[] messages { get; set; }
}

public sealed class CommunityChatMessage
{
    public int userId { get; set; }
    public string username { get; set; }
    public string role { get; set; }
    public string text { get; set; }
    public long sentAt { get; set; }
}
