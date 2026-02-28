import { useState, useRef } from 'react';
import './YouTubeDownload.css';

const API_URL = process.env.REACT_APP_API_URL || '';

export default function YouTubeDownload() {
    const [channelUrl, setChannelUrl] = useState('');
    const [maxVideos, setMaxVideos] = useState(10);
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [statusMsg, setStatusMsg] = useState('');
    const [videos, setVideos] = useState([]);
    const [downloadData, setDownloadData] = useState(null);
    const [error, setError] = useState('');
    const abortRef = useRef(null);

    const handleDownload = async () => {
        if (!channelUrl.trim()) return;

        setLoading(true);
        setProgress(0);
        setStatusMsg('Starting download...');
        setVideos([]);
        setDownloadData(null);
        setError('');

        try {
            const response = await fetch(`${API_URL}/api/youtube/channel-download`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ channelUrl: channelUrl.trim(), maxVideos }),
            });

            if (!response.ok) {
                const err = await response.json().catch(() => ({ error: 'Unknown error' }));
                throw new Error(err.error || `HTTP ${response.status}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    if (!line.startsWith('data: ')) continue;
                    const data = line.slice(6).trim();
                    if (data === '[DONE]') break;

                    try {
                        const parsed = JSON.parse(data);

                        if (parsed.type === 'status') {
                            setStatusMsg(parsed.message);
                            setProgress(parsed.progress || 0);
                        } else if (parsed.type === 'video') {
                            setVideos((prev) => [...prev, { index: parsed.index, title: parsed.title }]);
                            setProgress(parsed.progress || 0);
                        } else if (parsed.type === 'complete') {
                            setDownloadData(parsed.data);
                            setProgress(100);
                            setStatusMsg(`Done! Downloaded ${parsed.data.videoCount} videos.`);
                        } else if (parsed.type === 'error') {
                            setError(parsed.message);
                            setStatusMsg('');
                        }
                    } catch (e) {
                        // ignore parse errors
                    }
                }
            }
        } catch (err) {
            setError(err.message || 'Failed to download channel data');
            setStatusMsg('');
        } finally {
            setLoading(false);
        }
    };

    const handleSaveJson = () => {
        if (!downloadData) return;
        const blob = new Blob([JSON.stringify(downloadData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const channelName = channelUrl.split('@')[1]?.split('/')[0] || 'channel';
        a.download = `${channelName}_videos.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="yt-download">
            <div className="yt-download-card">
                <div className="yt-download-header">
                    <div className="yt-icon">▶</div>
                    <h2>YouTube Channel Download</h2>
                    <p className="yt-subtitle">Download metadata for videos from any YouTube channel</p>
                </div>

                <div className="yt-form">
                    <label className="yt-label">Channel URL</label>
                    <input
                        type="url"
                        className="yt-input"
                        placeholder="https://www.youtube.com/@channelname"
                        value={channelUrl}
                        onChange={(e) => setChannelUrl(e.target.value)}
                        disabled={loading}
                    />

                    <label className="yt-label">Max Videos</label>
                    <input
                        type="number"
                        className="yt-input yt-input-short"
                        min={1}
                        max={100}
                        value={maxVideos}
                        onChange={(e) => setMaxVideos(Math.min(100, Math.max(1, parseInt(e.target.value) || 1)))}
                        disabled={loading}
                    />

                    <button className="yt-btn" onClick={handleDownload} disabled={loading || !channelUrl.trim()}>
                        {loading ? 'Downloading...' : '⬇ Download Channel Data'}
                    </button>
                </div>

                {/* Progress bar */}
                {loading && (
                    <div className="yt-progress-section">
                        <div className="yt-progress-bar-bg">
                            <div
                                className="yt-progress-bar-fill"
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                        <p className="yt-progress-text">{statusMsg} ({Math.round(progress)}%)</p>
                    </div>
                )}

                {/* Error */}
                {error && <div className="yt-error">❌ {error}</div>}

                {/* Done status */}
                {!loading && statusMsg && !error && (
                    <p className="yt-done-text">✅ {statusMsg}</p>
                )}

                {/* Video list as they download */}
                {videos.length > 0 && (
                    <div className="yt-video-list">
                        <h3>Downloaded Videos</h3>
                        <ol>
                            {videos.map((v, i) => (
                                <li key={i} className="yt-video-item">
                                    <span className="yt-video-check">✓</span> {v.title}
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                {/* Download JSON button */}
                {downloadData && (
                    <button className="yt-btn yt-btn-save" onClick={handleSaveJson}>
                        💾 Save JSON File ({downloadData.videoCount} videos)
                    </button>
                )}

                {/* Preview */}
                {downloadData && (
                    <div className="yt-preview">
                        <h3>Data Preview</h3>
                        <div className="yt-preview-table-wrap">
                            <table className="yt-preview-table">
                                <thead>
                                    <tr>
                                        <th>#</th>
                                        <th>Title</th>
                                        <th>Duration</th>
                                        <th>Views</th>
                                        <th>Likes</th>
                                        <th>Comments</th>
                                        <th>Date</th>
                                        <th>Transcript</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {downloadData.videos.map((v, i) => (
                                        <tr key={i}>
                                            <td>{i + 1}</td>
                                            <td className="yt-title-cell">
                                                <a href={v.videoUrl} target="_blank" rel="noreferrer">
                                                    {v.title}
                                                </a>
                                            </td>
                                            <td>{v.duration}</td>
                                            <td>{v.viewCount?.toLocaleString()}</td>
                                            <td>{v.likeCount?.toLocaleString()}</td>
                                            <td>{v.commentCount?.toLocaleString()}</td>
                                            <td>{v.releaseDate}</td>
                                            <td>{v.transcript && v.transcript !== 'Transcript not available' ? '✓' : '✗'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
