// ── JSON Tool declarations (sent to OpenAI so it knows what functions exist) ──

const KEY_NOTE = 'Use the field name from the JSON data keys listed in the message header. Common fields: viewCount, likeCount, commentCount, durationSeconds, releaseDate. Both camelCase and snake_case are accepted (e.g. view_count maps to viewCount).';

export const JSON_TOOL_DECLARATIONS = [
    {
        name: 'compute_stats_json',
        description:
            'Compute descriptive statistics (mean, median, std, min, max, count) for a numeric field in the loaded YouTube channel JSON data. ' +
            'Use this when the user asks about averages, statistics, distributions, or ranges for any metric like viewCount, likeCount, commentCount, durationSeconds. ' +
            KEY_NOTE,
        parameters: {
            type: 'OBJECT',
            properties: {
                field: {
                    type: 'STRING',
                    description: 'Exact field name from the JSON data keys (e.g. viewCount, likeCount, commentCount, durationSeconds). ' + KEY_NOTE,
                },
            },
            required: ['field'],
        },
    },
    {
        name: 'plot_metric_vs_time',
        description:
            'Create a bar/line chart plotting a numeric metric (views, likes, comments, etc.) versus the video release date. ' +
            'Use this when the user asks to "plot", "chart", "graph", or "visualize" any metric over time. ' +
            KEY_NOTE,
        parameters: {
            type: 'OBJECT',
            properties: {
                metric: {
                    type: 'STRING',
                    description: 'The numeric field to plot on the Y axis (e.g. viewCount, likeCount, commentCount, durationSeconds). ' + KEY_NOTE,
                },
                chart_title: {
                    type: 'STRING',
                    description: 'A descriptive title for the chart.',
                },
            },
            required: ['metric'],
        },
    },
    {
        name: 'play_video',
        description:
            'Show a clickable YouTube video card in the chat. Use this when the user says "play", "open", "show", or "watch" a specific video. ' +
            'The user may refer to a video by title keyword (e.g. "play the asbestos video"), ordinal (e.g. "play the first video"), ' +
            'or ranking (e.g. "play the most viewed video"). Find the best matching video and return its info.',
        parameters: {
            type: 'OBJECT',
            properties: {
                query: {
                    type: 'STRING',
                    description: 'How the user identified the video — title keyword, ordinal ("first", "third"), or ranking ("most viewed", "most liked").',
                },
            },
            required: ['query'],
        },
    },
    {
        name: 'generateImage',
        description:
            'Generate an AI image using DALL-E based on a text prompt. Use this when the user asks to "generate", "create", "make", or "draw" an image. ' +
            'The user may also provide an anchor/reference image (drag in an image + describe what to generate).',
        parameters: {
            type: 'OBJECT',
            properties: {
                prompt: {
                    type: 'STRING',
                    description: 'Detailed text prompt describing the image to generate.',
                },
            },
            required: ['prompt'],
        },
    },
];

// ── Math helpers ────────────────────────────────────────────────────────────

function median(arr) {
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function std(arr, mean) {
    const sqDiffs = arr.map((v) => (v - mean) ** 2);
    return Math.sqrt(sqDiffs.reduce((a, b) => a + b, 0) / arr.length);
}

function fmt(n) {
    return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// ── Resolve a video from a query ─────────────────────────────────────────────

function resolveVideo(query, items) {
    const q = query.toLowerCase().trim();

    // ordinal: "first", "second", "third", "1st", "2nd", etc.
    const ordinals = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, sixth: 5, seventh: 6, eighth: 7, ninth: 8, tenth: 9 };
    for (const [word, idx] of Object.entries(ordinals)) {
        if (q.includes(word) && idx < items.length) return items[idx];
    }
    const numMatch = q.match(/(\d+)(?:st|nd|rd|th)/);
    if (numMatch) {
        const idx = parseInt(numMatch[1], 10) - 1;
        if (idx >= 0 && idx < items.length) return items[idx];
    }

    // ranking: "most viewed", "most liked", "most commented", "least viewed"
    if (q.includes('most viewed') || q.includes('highest view')) {
        return [...items].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))[0];
    }
    if (q.includes('least viewed') || q.includes('lowest view')) {
        return [...items].sort((a, b) => (a.viewCount || 0) - (b.viewCount || 0))[0];
    }
    if (q.includes('most liked') || q.includes('highest like')) {
        return [...items].sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0))[0];
    }
    if (q.includes('most comment')) {
        return [...items].sort((a, b) => (b.commentCount || 0) - (a.commentCount || 0))[0];
    }
    if (q.includes('latest') || q.includes('newest') || q.includes('recent')) {
        return [...items].sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''))[0];
    }
    if (q.includes('oldest') || q.includes('earliest')) {
        return [...items].sort((a, b) => (a.releaseDate || '').localeCompare(b.releaseDate || ''))[0];
    }

    // keyword match on title
    const words = q.replace(/play|open|show|watch|video|the/gi, '').trim().split(/\s+/).filter(Boolean);
    if (words.length > 0) {
        let bestMatch = null;
        let bestScore = 0;
        for (const item of items) {
            const title = (item.title || '').toLowerCase();
            const score = words.filter((w) => title.includes(w)).length;
            if (score > bestScore) {
                bestScore = score;
                bestMatch = item;
            }
        }
        if (bestMatch) return bestMatch;
    }

    return items[0]; // fallback to first video
}

// ── Client-side tool executor for JSON data ──────────────────────────────────

export function executeJsonTool(toolName, args, jsonData) {
    // jsonData is the parsed JSON - might be array or object with .videos
    const items = Array.isArray(jsonData)
        ? jsonData
        : (jsonData?.videos || jsonData?.items || jsonData?.data || jsonData?.results || [jsonData]);

    // Field name alias map: snake_case → camelCase (and common variants)
    const FIELD_ALIASES = {
        view_count: 'viewCount',
        views: 'viewCount',
        like_count: 'likeCount',
        likes: 'likeCount',
        comment_count: 'commentCount',
        comments: 'commentCount',
        duration_seconds: 'durationSeconds',
        published_at: 'releaseDate',
        publish_date: 'releaseDate',
        release_date: 'releaseDate',
        video_url: 'videoUrl',
        url: 'videoUrl',
    };

    // Resolve a field name to the actual key in the data
    const resolveField = (field) => {
        if (!field) return field;
        // Check if the field exists directly
        if (items.length > 0 && items[0][field] !== undefined) return field;
        // Try alias
        const alias = FIELD_ALIASES[field.toLowerCase()];
        if (alias && items.length > 0 && items[0][alias] !== undefined) return alias;
        // Try case-insensitive match
        if (items.length > 0) {
            const keys = Object.keys(items[0]);
            const match = keys.find(k => k.toLowerCase() === field.toLowerCase());
            if (match) return match;
        }
        return field; // fallback to original
    };

    switch (toolName) {
        case 'compute_stats_json': {
            const resolvedField = resolveField(args.field);
            const values = items
                .map((item) => parseFloat(item[resolvedField]))
                .filter((v) => !isNaN(v));

            if (values.length === 0) {
                return { error: `No numeric values found for field "${resolvedField}"` };
            }

            const sum = values.reduce((a, b) => a + b, 0);
            const mean = sum / values.length;
            const med = median(values);
            const stdDev = std(values, mean);
            const min = Math.min(...values);
            const max = Math.max(...values);

            return {
                field: resolvedField,
                count: values.length,
                mean: fmt(mean),
                median: fmt(med),
                std: fmt(stdDev),
                min: fmt(min),
                max: fmt(max),
            };
        }

        case 'plot_metric_vs_time': {
            const { chart_title } = args;
            const resolvedMetric = resolveField(args.metric);
            // Also resolve the date field
            const dateField = resolveField('releaseDate') || 'releaseDate';
            const chartData = items
                .filter((item) => item[resolvedMetric] != null && item[dateField])
                .sort((a, b) => (a[dateField] || '').localeCompare(b[dateField] || ''))
                .map((item) => ({
                    date: item[dateField],
                    value: parseFloat(item[resolvedMetric]) || 0,
                    title: (item.title || '').slice(0, 40) + (item.title?.length > 40 ? '…' : ''),
                    fullTitle: item.title || '',
                }));

            return {
                _chartType: 'metric_vs_time',
                metric: resolvedMetric,
                chartTitle: chart_title || `${resolvedMetric} over time`,
                data: chartData,
            };
        }

        case 'play_video': {
            const { query } = args;
            const video = resolveVideo(query, items);
            if (!video) return { error: 'No matching video found' };

            // Extract video ID from URL
            const videoUrl = video.videoUrl || '';
            const videoIdMatch = videoUrl.match(/[?&]v=([^&]+)/) || videoUrl.match(/youtu\.be\/([^?]+)/);
            const videoId = videoIdMatch ? videoIdMatch[1] : '';

            return {
                _cardType: 'video',
                title: video.title || 'Unknown',
                videoUrl: videoUrl,
                videoId: videoId,
                thumbnail: videoId ? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg` : '',
                viewCount: video.viewCount,
                likeCount: video.likeCount,
                duration: video.duration,
                releaseDate: video.releaseDate,
            };
        }

        case 'generateImage': {
            // This returns a marker; actual generation is handled via server API
            const { prompt } = args;
            return {
                _actionType: 'generateImage',
                prompt,
            };
        }

        default:
            return { error: `Unknown tool: ${toolName}` };
    }
}
