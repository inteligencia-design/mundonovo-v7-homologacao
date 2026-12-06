"""Find public, active, embeddable broadcasts on the official CNN Money channel."""
import datetime as dt
import json
import os
import pathlib
import re
import urllib.parse
import urllib.request

CHANNEL = "UCqfm5IQhpMlfeAWMmVL_uNg"
OUTPUT = pathlib.Path("data/cnn-money-live.json")


def api(key, endpoint, **params):
    query = urllib.parse.urlencode(params)
    request = urllib.request.Request(
        "https://www.googleapis.com/youtube/v3/" + endpoint + "?" + query,
        headers={"X-Goog-Api-Key": key},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.load(response)["items"]
    except (OSError, ValueError, KeyError) as exc:
        # Avoid logging request URLs or credential values.
        raise SystemExit(f"YouTube Data API {endpoint} failed: {getattr(exc, 'code', type(exc).__name__)}") from None


def discover(key):
    matches = api(
        key, "search", part="id", channelId=CHANNEL, type="video",
        eventType="live", videoEmbeddable="true", maxResults=50,
    )
    ids = list(dict.fromkeys(
        vid for hit in matches
        if isinstance(vid := hit.get("id", {}).get("videoId"), str)
        and re.fullmatch(r"[A-Za-z0-9_-]{11}", vid)
    ))
    if not ids:
        return []
    details = api(key, "videos", part="snippet,status,liveStreamingDetails", id=",".join(ids))
    live = []
    for video in details:
        snippet = video.get("snippet", {})
        stream = video.get("liveStreamingDetails", {})
        status = video.get("status", {})
        if (
            video.get("id") in ids
            and snippet.get("channelId") == CHANNEL
            and snippet.get("liveBroadcastContent") == "live"
            and status.get("privacyStatus") == "public"
            and status.get("embeddable") is True
            and stream.get("actualStartTime")
            and not stream.get("actualEndTime")
        ):
            live.append({"id": video["id"], "started_at": stream["actualStartTime"]})
    return sorted(live, key=lambda video: video["started_at"], reverse=True)


def main():
    key = os.environ.get("YOUTUBE_API_KEY", "").strip()
    result = {"source": "youtube_api", "channel": CHANNEL}
    if key:
        result["videos"] = discover(key)
        result["checked_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
        print(f"Active embeddable broadcasts: {len(result['videos'])}")
    else:
        result.update(status="configuration_required", videos=[])
        print("::warning::YOUTUBE_API_KEY is missing. The portal will show the official links.")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
