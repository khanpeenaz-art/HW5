import { useState } from 'react';

const API_URL = process.env.REACT_APP_API_URL || '';

export default function GeneratedImage({ image }) {
    const [enlarged, setEnlarged] = useState(false);

    if (!image?.url) return null;

    // Resolve local paths (e.g. /api/uploads/...) to full server URL
    const imgUrl = image.url.startsWith('/') ? `${API_URL}${image.url}` : image.url;

    const handleDownload = async () => {
        try {
            const resp = await fetch(imgUrl);
            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `generated_${Date.now()}.png`;
            a.click();
            URL.revokeObjectURL(url);
        } catch {
            window.open(imgUrl, '_blank');
        }
    };

    return (
        <>
            <div className="generated-image-wrap" onClick={() => setEnlarged(true)}>
                <img src={imgUrl} alt={image.prompt || 'Generated image'} className="generated-image-thumb" />
                {image.prompt && <p className="generated-image-prompt">🎨 {image.prompt}</p>}
                <p className="generated-image-hint">Click to enlarge • Right-click to save</p>
            </div>

            {enlarged && (
                <div className="lightbox-overlay" onClick={() => setEnlarged(false)}>
                    <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
                        <img src={imgUrl} alt={image.prompt || 'Generated image'} className="lightbox-image" />
                        {image.prompt && <p className="lightbox-prompt">🎨 {image.prompt}</p>}
                        <div className="lightbox-actions">
                            <button className="lightbox-btn" onClick={handleDownload}>⬇ Download</button>
                            <button className="lightbox-btn" onClick={() => setEnlarged(false)}>✕ Close</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
