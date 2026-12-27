using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class AccountApi : IDisposable
{
    internal static readonly Uri Server = new Uri(LauncherBuild.PublicOrigin);
    private readonly HttpClient http;

    internal AccountApi()
    {
        http = new HttpClient(new HttpClientHandler
        {
            AllowAutoRedirect = false,
            CookieContainer = new CookieContainer(),
            UseCookies = true
        });
        http.Timeout = TimeSpan.FromSeconds(15);
    }

    internal async Task<T> Send<T>(string method, string path, object body = null,
        CancellationToken cancellation = default(CancellationToken))
    {
        var json = new JavaScriptSerializer();
        using (var request = new HttpRequestMessage(new HttpMethod(method), new Uri(Server, "account/" + path)))
        {
            if (method != "GET") request.Headers.TryAddWithoutValidation("Origin", Server.GetLeftPart(UriPartial.Authority));
            if (body != null) request.Content = new StringContent(json.Serialize(body), Encoding.UTF8, "application/json");
            using (HttpResponseMessage response = await http.SendAsync(request, cancellation).ConfigureAwait(false))
            {
                if (response.StatusCode == HttpStatusCode.NoContent) return default(T);
                string message = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                if (!response.IsSuccessStatusCode)
                {
                    throw new AccountApiException(response.StatusCode, ReadError(message, json));
                }
                return json.Deserialize<T>(message);
            }
        }
    }

    internal async Task<byte[]> CreateGameSession(int accountId)
    {
        var session = await Send<GameLaunchResponse>("POST", "game").ConfigureAwait(false);
        object playerId, token;
        if (session == null || session.player == null || string.IsNullOrWhiteSpace(session.language)
            || !session.player.TryGetValue("userid", out playerId) || !object.Equals(playerId, accountId)
            || !session.player.TryGetValue("token", out token) || string.IsNullOrWhiteSpace(token as string))
            throw new InvalidDataException("O servidor não confirmou a sessão de jogo desta conta.");
        return Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(session));
    }

    private static string ReadError(string message, JavaScriptSerializer json)
    {
        const string fallback = "Não foi possível concluir a operação.";
        try
        {
            var error = json.Deserialize<ApiErrorBody>(message);
            return error == null || string.IsNullOrWhiteSpace(error.error) ? fallback : error.error;
        }
        catch (ArgumentException) { return fallback; }
        catch (InvalidOperationException) { return fallback; }
    }

    public void Dispose() { http.Dispose(); }
}

internal sealed class AccountApiException : Exception
{
    internal readonly HttpStatusCode Status;
    internal AccountApiException(HttpStatusCode status, string message) : base(message) { Status = status; }
}

public sealed class ApiErrorBody { public string error { get; set; } }
public sealed class AuthResponse
{
    public PlayerAccount user { get; set; }
    public bool verificationRequired { get; set; }
}
public sealed class PlayerAccount
{
    public int id { get; set; }
    public string username { get; set; }
    public string email { get; set; }
    public string role { get; set; }
    public bool canManageRoles { get; set; }
    public string language { get; set; }
}
public sealed class GameLaunchResponse
{
    public Dictionary<string, object> player { get; set; }
    public string language { get; set; }
}
public sealed class FriendPlayer
{
    public int user_id { get; set; }
    public string username { get; set; }
    public int level { get; set; }
    public bool online { get; set; }
    public int? request_id { get; set; }
    public string relation { get; set; }
    public long? gift_ready_at { get; set; }
}
public sealed class GiftResponse
{
    public int gift_id { get; set; }
    public long? gift_ready_at { get; set; }
}
public sealed class ServerOverview
{
    public int registered { get; set; }
    public int online { get; set; }
}
public sealed class ServerStatus
{
    public bool map3Enabled { get; set; }
    public string[] events { get; set; }
}
public sealed class ServerPresence
{
    public int registered { get; set; }
    public string[] players { get; set; }
}
public sealed class RankingPage
{
    public int page { get; set; }
    public bool hasMore { get; set; }
    public RankedPlayer[] players { get; set; }
    public RankedAlliance[] alliances { get; set; }
}
public sealed class RankedAlliance
{
    public int position { get; set; }
    public string name { get; set; }
    public int mapVersion { get; set; }
    public int members { get; set; }
    public string points { get; set; }
}
public sealed class RankedPlayer
{
    public int position { get; set; }
    public int id { get; set; }
    public string username { get; set; }
    public int level { get; set; }
    public int? mapVersion { get; set; }
    public string resources { get; set; }
    public int attacks { get; set; }
    public int outposts { get; set; }
}
public sealed class NewsFeed { public NewsArticle[] articles { get; set; } }
public sealed class NewsArticle
{
    public string publishedOn { get; set; }
    public string title { get; set; }
    public string body { get; set; }
}
public sealed class FriendList
{
    public FriendPlayer[] friends { get; set; }
    public FriendPlayer[] incoming { get; set; }
    public FriendPlayer[] outgoing { get; set; }
}
public sealed class FriendSearch { public FriendPlayer[] players { get; set; } }
public sealed class ReferralInvite
{
    public string code { get; set; }
    public int reward { get; set; }
    public bool enabled { get; set; }
    public int invites { get; set; }
    public long shinyEarned { get; set; }
    public string inviteLink { get; set; }
}
public sealed class ReferralSettings
{
    public int revision { get; set; }
    public bool enabled { get; set; }
    public int amount { get; set; }
}
public sealed class ReferralManagement
{
    public ReferralSettings settings { get; set; }
    public int page { get; set; }
    public bool hasMore { get; set; }
    public ReferralManagementRow[] rows { get; set; }
}
public sealed class ReferralManagementRow
{
    public string username { get; set; }
    public string code { get; set; }
    public int conversions { get; set; }
    public string shiny { get; set; }
}
public sealed class ModeratedPlayer
{
    public int id { get; set; }
    public string username { get; set; }
    public string email { get; set; }
    public string role { get; set; }
    public bool roleProtected { get; set; }
    public bool banned { get; set; }
    public string bannedAt { get; set; }
    public string banReason { get; set; }
    public bool archived { get; set; }
    public bool banProtected { get; set; }
    public bool shinyLocked { get; set; }
    public int? credits { get; set; }
}
public sealed class GameSessionDisconnectResponse
{
    public bool disconnected { get; set; }
}
public sealed class PlayersPage
{
    public ModeratedPlayer[] players { get; set; }
    public int total { get; set; }
    public int pageSize { get; set; }
}
