from fastapi import FastAPI, HTTPException, BackgroundTasks, Query
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
import subprocess
import asyncio
import json
import os
import re
import uuid
import shutil
from pathlib import Path
from typing import Optional
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="MusicDL API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- CONFIG ---
MUSIC_DIR = Path(os.environ.get("MUSIC_DIR", "/music"))  # Navidrome music folder
CACHE_DIR = Path(os.environ.get("CACHE_DIR", "/tmp/musicdl_cache"))
CACHE_DIR.mkdir(parents=True, exist_ok=True)
MUSIC_DIR.mkdir(parents=True, exist_ok=True)

# In-memory job store
jobs: dict = {}


# --- SEARCH ---
@app.get("/api/search")
async def search(q: str = Query(..., min_length=1)):
    """Search YouTube for tracks using yt-dlp"""
    try:
        cmd = [
            "yt-dlp",
            f"ytsearch10:{q}",
            "--dump-json",
            "--flat-playlist",
            "--no-warnings",
            "--default-search", "ytsearch",
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=30)

        results = []
        for line in stdout.decode().splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                data = json.loads(line)
                duration = data.get("duration")
                if duration:
                    mins = int(duration) // 60
                    secs = int(duration) % 60
                    duration_str = f"{mins}:{secs:02d}"
                else:
                    duration_str = "?"

                # Get best thumbnail
                thumbnails = data.get("thumbnails", [])
                thumb = ""
                if thumbnails:
                    thumb = thumbnails[-1].get("url", "")
                if not thumb:
                    vid_id = data.get("id", "")
                    thumb = f"https://i.ytimg.com/vi/{vid_id}/mqdefault.jpg"

                results.append({
                    "id": data.get("id"),
                    "title": data.get("title", "Unknown"),
                    "uploader": data.get("uploader", data.get("channel", "Unknown")),
                    "duration": duration_str,
                    "duration_seconds": duration,
                    "thumbnail": thumb,
                    "url": data.get("url") or f"https://www.youtube.com/watch?v={data.get('id')}",
                    "view_count": data.get("view_count", 0),
                })
            except json.JSONDecodeError:
                continue

        return {"results": results, "query": q}

    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Search timed out")
    except Exception as e:
        logger.error(f"Search error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# --- STREAM (stream audio directly without saving) ---
@app.get("/api/stream/{video_id}")
async def stream_audio(video_id: str):
    """Stream audio directly from YouTube via yt-dlp"""
    try:
        # Get direct audio URL from yt-dlp
        cmd = [
            "yt-dlp",
            f"https://www.youtube.com/watch?v={video_id}",
            "--get-url",
            "-f", "bestaudio[ext=m4a]/bestaudio/best",
            "--no-warnings",
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=20)
        audio_url = stdout.decode().strip()

        if not audio_url:
            raise HTTPException(status_code=404, detail="Could not get audio URL")

        # Proxy the stream
        import httpx
        async def stream_generator():
            async with httpx.AsyncClient(follow_redirects=True, timeout=60) as client:
                async with client.stream("GET", audio_url) as response:
                    async for chunk in response.aiter_bytes(chunk_size=8192):
                        yield chunk

        return StreamingResponse(
            stream_generator(),
            media_type="audio/mp4",
            headers={"Accept-Ranges": "bytes"},
        )

    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Stream timed out")
    except Exception as e:
        logger.error(f"Stream error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# --- DOWNLOAD TO NAVIDROME ---
@app.post("/api/download/{video_id}")
async def download_track(video_id: str, background_tasks: BackgroundTasks):
    """Download track to Navidrome music directory"""
    job_id = str(uuid.uuid4())
    jobs[job_id] = {"status": "pending", "video_id": video_id, "progress": 0, "file": None, "error": None}
    background_tasks.add_task(run_download, job_id, video_id)
    return {"job_id": job_id}


async def run_download(job_id: str, video_id: str):
    jobs[job_id]["status"] = "downloading"
    try:
        out_template = str(MUSIC_DIR / "%(artist,uploader)s - %(title)s.%(ext)s")
        cmd = [
            "yt-dlp",
            f"https://www.youtube.com/watch?v={video_id}",
            "-f", "bestaudio[ext=m4a]/bestaudio/best",
            "--extract-audio",
            "--audio-format", "mp3",
            "--audio-quality", "0",
            "--embed-thumbnail",
            "--add-metadata",
            "-o", out_template,
            "--no-warnings",
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=120)

        if proc.returncode == 0:
            jobs[job_id]["status"] = "done"
            jobs[job_id]["progress"] = 100
        else:
            jobs[job_id]["status"] = "error"
            jobs[job_id]["error"] = stderr.decode()
            logger.error(f"Download error for {video_id}: {stderr.decode()}")

    except asyncio.TimeoutError:
        jobs[job_id]["status"] = "error"
        jobs[job_id]["error"] = "Download timed out"
    except Exception as e:
        jobs[job_id]["status"] = "error"
        jobs[job_id]["error"] = str(e)


@app.get("/api/download/status/{job_id}")
async def download_status(job_id: str):
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail="Job not found")
    return jobs[job_id]


@app.get("/api/health")
async def health():
    # Check yt-dlp available
    try:
        result = subprocess.run(["yt-dlp", "--version"], capture_output=True, text=True, timeout=5)
        ytdlp_version = result.stdout.strip()
    except Exception:
        ytdlp_version = "not found"

    return {
        "status": "ok",
        "yt_dlp": ytdlp_version,
        "music_dir": str(MUSIC_DIR),
        "music_dir_exists": MUSIC_DIR.exists(),
    }
