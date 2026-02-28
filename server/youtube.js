// ── YouTube Channel Download API ──────────────────────────────────────────────
// Uses yt-dlp for reliable channel scraping and youtube-transcript for transcripts

const { execSync, spawn } = require('child_process');

function getYtDlpPath() {
    try {
        return execSync('which yt-dlp', { encoding: 'utf-8' }).trim();
    } catch {
        return 'yt-dlp';
    }
}

// Get list of video URLs from a channel (fast, flat playlist)
function getChannelVideoIds(channelUrl, maxVideos) {
    const ytdlp = getYtDlpPath();
    const cmd = `${ytdlp} --flat-playlist -I 1:${maxVideos} --print "%(id)s" "${channelUrl}/videos"`;
    const output = execSync(cmd, { encoding: 'utf-8', timeout: 60000 });
    return output.trim().split('\n').filter(Boolean);
}

// Get full metadata for a single video via yt-dlp
function getVideoMetadata(videoId) {
    const ytdlp = getYtDlpPath();
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    const cmd = `${ytdlp} --dump-json --no-download "${url}"`;
    const output = execSync(cmd, { encoding: 'utf-8', timeout: 60000 });
    return JSON.parse(output);
}

// Get transcript via yt-dlp auto-subtitles (VTT format)
function getTranscript(videoId) {
    const ytdlp = getYtDlpPath();
    const os = require('os');
    const path = require('path');
    const fs = require('fs');
    const tmpDir = os.tmpdir();
    const outPath = path.join(tmpDir, `yt_sub_${videoId}`);
    const vttFile = `${outPath}.en.vtt`;

    try {
        // Clean up any previous file
        try { fs.unlinkSync(vttFile); } catch { }

        execSync(
            `${ytdlp} --write-auto-subs --sub-lang en --skip-download --sub-format vtt -o "${outPath}" "https://www.youtube.com/watch?v=${videoId}"`,
            { encoding: 'utf-8', timeout: 30000, stdio: 'pipe' }
        );

        if (!fs.existsSync(vttFile)) return null;

        const vtt = fs.readFileSync(vttFile, 'utf-8');
        // Parse VTT: extract text lines, remove timestamps and HTML tags, deduplicate
        const lines = vtt.split('\n');
        const textLines = [];
        const seen = new Set();
        for (const line of lines) {
            if (!line.trim() || line.includes('-->') || line.startsWith('WEBVTT') || line.startsWith('Kind:') || line.startsWith('Language:') || line.startsWith('NOTE')) continue;
            const clean = line.replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, '').trim();
            if (clean && !seen.has(clean)) {
                seen.add(clean);
                textLines.push(clean);
            }
        }

        // Clean up temp file
        try { fs.unlinkSync(vttFile); } catch { }

        return textLines.length > 0 ? textLines.join(' ') : null;
    } catch (err) {
        try { fs.unlinkSync(vttFile); } catch { }
        return null;
    }
}

// Format duration from seconds to HH:MM:SS
function formatDuration(seconds) {
    if (!seconds) return 'N/A';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

// Format date from YYYYMMDD to YYYY-MM-DD
function formatDate(dateStr) {
    if (!dateStr || dateStr.length !== 8) return dateStr || 'N/A';
    return `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}`;
}

// Main handler: SSE endpoint
function registerYouTubeRoutes(app) {
    app.post('/api/youtube/channel-download', async (req, res) => {
        const { channelUrl, maxVideos = 10 } = req.body;

        if (!channelUrl) {
            return res.status(400).json({ error: 'channelUrl is required' });
        }

        const limit = Math.min(Math.max(1, parseInt(maxVideos) || 10), 100);

        // Set up SSE
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');

        const send = (data) => {
            res.write(`data: ${JSON.stringify(data)}\n\n`);
        };

        try {
            // Step 1: Get video IDs
            send({ type: 'status', message: `Fetching video list from channel...`, progress: 0 });

            let videoIds;
            try {
                videoIds = getChannelVideoIds(channelUrl, limit);
            } catch (err) {
                send({ type: 'error', message: `Failed to fetch channel videos: ${err.message}` });
                res.write('data: [DONE]\n\n');
                return res.end();
            }

            if (!videoIds.length) {
                send({ type: 'error', message: 'No videos found for this channel' });
                res.write('data: [DONE]\n\n');
                return res.end();
            }

            send({ type: 'status', message: `Found ${videoIds.length} videos. Downloading metadata...`, progress: 5 });

            // Step 2: Fetch metadata + transcript for each video
            const videos = [];
            for (let i = 0; i < videoIds.length; i++) {
                const videoId = videoIds[i];
                const progressPct = 5 + Math.round((i / videoIds.length) * 90);
                send({
                    type: 'status',
                    message: `Processing video ${i + 1}/${videoIds.length}...`,
                    progress: progressPct,
                });

                try {
                    // Get metadata via yt-dlp
                    const meta = getVideoMetadata(videoId);

                    // Get transcript
                    const transcript = await getTranscript(videoId);

                    videos.push({
                        title: meta.title || 'N/A',
                        description: (meta.description || '').slice(0, 2000),
                        transcript: transcript || 'Transcript not available',
                        duration: formatDuration(meta.duration),
                        durationSeconds: meta.duration || 0,
                        releaseDate: formatDate(meta.upload_date),
                        viewCount: meta.view_count || 0,
                        likeCount: meta.like_count || 0,
                        commentCount: meta.comment_count || 0,
                        videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
                    });

                    send({
                        type: 'video',
                        index: i,
                        title: meta.title,
                        progress: progressPct,
                    });
                } catch (err) {
                    console.error(`[YouTube] Error processing video ${videoId}:`, err.message);
                    videos.push({
                        title: `Error: ${videoId}`,
                        description: `Failed to fetch: ${err.message}`,
                        transcript: 'N/A',
                        duration: 'N/A',
                        durationSeconds: 0,
                        releaseDate: 'N/A',
                        viewCount: 0,
                        likeCount: 0,
                        commentCount: 0,
                        videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
                    });
                }
            }

            // Step 3: Return the complete data
            const result = {
                channelUrl,
                downloadedAt: new Date().toISOString(),
                videoCount: videos.length,
                videos,
            };

            send({ type: 'complete', data: result, progress: 100 });
        } catch (err) {
            console.error('[YouTube] Channel download error:', err.message);
            send({ type: 'error', message: err.message });
        }

        res.write('data: [DONE]\n\n');
        res.end();
    });
}

module.exports = { registerYouTubeRoutes };
