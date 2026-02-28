export default function VideoCard({ video }) {
    if (!video) return null;

    const { title, videoUrl, thumbnail, viewCount, likeCount, duration, releaseDate } = video;

    return (
        <a
            href={videoUrl}
            target="_blank"
            rel="noreferrer"
            className="video-card"
        >
            <div className="video-card-thumb-wrap">
                {thumbnail ? (
                    <img src={thumbnail} alt={title} className="video-card-thumb" />
                ) : (
                    <div className="video-card-thumb-placeholder">▶</div>
                )}
                {duration && <span className="video-card-duration">{duration}</span>}
            </div>
            <div className="video-card-info">
                <h4 className="video-card-title">{title}</h4>
                <div className="video-card-meta">
                    {viewCount != null && <span>👁 {Number(viewCount).toLocaleString()} views</span>}
                    {likeCount != null && <span>👍 {Number(likeCount).toLocaleString()}</span>}
                    {releaseDate && <span>📅 {releaseDate}</span>}
                </div>
                <span className="video-card-cta">▶ Watch on YouTube</span>
            </div>
        </a>
    );
}
