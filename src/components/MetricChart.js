import { useState } from 'react';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';

const BAR_COLOR = '#818cf8';

function CustomTooltip({ active, payload }) {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
        <div style={{
            background: 'rgba(15, 15, 35, 0.95)',
            border: '1px solid rgba(129,140,248,0.25)',
            borderRadius: 10,
            padding: '0.65rem 0.9rem',
            fontSize: '0.82rem',
            fontFamily: 'Inter, sans-serif',
            color: '#e2e8f0',
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
            maxWidth: 280,
        }}>
            <p style={{ margin: '0 0 0.3rem', fontWeight: 700, color: '#fff', fontSize: '0.85rem' }}>{d.fullTitle}</p>
            <p style={{ margin: '0.15rem 0', color: BAR_COLOR }}>
                {payload[0].name}: <strong>{Number(d.value).toLocaleString()}</strong>
            </p>
            <p style={{ margin: '0.15rem 0', opacity: 0.5, fontSize: '0.75rem' }}>{d.date}</p>
        </div>
    );
}

export default function MetricChart({ data, metric, chartTitle }) {
    const [enlarged, setEnlarged] = useState(false);

    if (!data?.length) return null;

    const handleDownload = () => {
        // Render chart data as CSV for download
        const csv = ['Date,Title,' + metric, ...data.map(d => `${d.date},"${d.fullTitle}",${d.value}`)].join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${metric}_chart.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const chart = (height, width = '100%') => (
        <ResponsiveContainer width={width} height={height}>
            <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 64 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
                <XAxis
                    dataKey="title"
                    tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 10, fontFamily: 'Inter,sans-serif' }}
                    axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
                    tickLine={false}
                    angle={-25}
                    textAnchor="end"
                    interval={0}
                />
                <YAxis
                    tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: 'Inter,sans-serif' }}
                    axisLine={false}
                    tickLine={false}
                    width={65}
                    tickFormatter={(v) => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : v}
                />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(129,140,248,0.08)' }} />
                <Bar dataKey="value" name={metric} fill={BAR_COLOR} radius={[5, 5, 0, 0]} />
            </BarChart>
        </ResponsiveContainer>
    );

    return (
        <>
            <div className="metric-chart-wrap" onClick={() => setEnlarged(true)} style={{ cursor: 'pointer' }}>
                <p className="metric-chart-label">{chartTitle}</p>
                {chart(260)}
                <p className="metric-chart-hint">Click to enlarge</p>
            </div>

            {enlarged && (
                <div className="lightbox-overlay" onClick={() => setEnlarged(false)}>
                    <div className="lightbox-content lightbox-chart" onClick={(e) => e.stopPropagation()}>
                        <p className="metric-chart-label" style={{ fontSize: '1.1rem', marginBottom: 16 }}>{chartTitle}</p>
                        {chart(420)}
                        <div className="lightbox-actions">
                            <button className="lightbox-btn" onClick={handleDownload}>⬇ Download CSV</button>
                            <button className="lightbox-btn" onClick={() => setEnlarged(false)}>✕ Close</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
