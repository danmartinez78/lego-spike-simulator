// Mission planning maps (server/plans.mjs): a field's mat with numbered pins on
// the missions and the robot's trips between them, printed to plan a match.
// Team strategy, so only coaches and signed-in students can read them.

import { get, writable } from 'svelte/store';
import { studentStore } from '$lib/team';
import { px, pz, type MatView } from '$lib/spike/checkdraw';

export interface PlanPoint {
    // mm from the mat's center, x to the right and z down the mat.
    x: number;
    z: number;
}

export interface PlanPin extends PlanPoint {
    number: number;
    label: string;
    // Where a student dragged the label: its center, in mm from the pin.
    // Without it the label finds a free spot by itself.
    labelAt?: { dx: number; dz: number };
}

export interface PlanTrip {
    name: string;
    color: string;
    notes: string;
    // From the launch area, past the missions, and back.
    points: PlanPoint[];
    // Where a student dragged the trip's name: its center, in mm from the
    // trip's first point.
    labelAt?: { dx: number; dz: number };
}

export interface Plan {
    id?: string;
    title: string;
    field: string;
    pins: PlanPin[];
    trips: PlanTrip[];
    notes: string;
    // Trip names in a key under the map instead of on it.
    tripKey?: boolean;
    // Locked by a coach: students can open and print it, and save a copy.
    locked?: boolean;
    updated?: string;
    by?: string;
}

// Easy to tell apart, also when printed.
export const tripColors = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2'];

// A different line for each trip too, so trips stay apart in black and white.
const tripDashes = [[], [14, 7], [3, 6], [16, 6, 3, 6], [8, 8], [24, 8]];

export function tripDash(index: number, unit = 1) {
    return tripDashes[index % tripDashes.length].map((n) => n * unit);
}

// The badge at a trip's start, with its number.
export function tripBadgeRadius(unit = 1) {
    return 9 * unit;
}

export const planMapOpen = writable(false);

// ---- Server ----------------------------------------------------------------------

// A student's sign-in wins on a shared computer; otherwise a coach signed in to
// the coach page uses the coach API, as in the Missions window.
function request(coach: boolean, method: string, path: string, body?: unknown) {
    const student = get(studentStore);
    const headers: Record<string, string> = {};
    if (!coach && student) headers['X-Student-Code'] = student.code;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(`api/${coach ? 'admin' : 'student'}/plans${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
        redirect: 'manual',
        cache: 'no-store'
    }).then(async (response) => {
        if (!response.ok) {
            let message = `${response.status}`;
            try {
                message = (await response.json()).error ?? message;
            } catch {
                message = 'Sign in first';
            }
            throw new Error(message);
        }
        return await response.json();
    });
}

export async function listPlans(coach: boolean): Promise<Plan[]> {
    return (await request(coach, 'GET', '')).plans ?? [];
}

export async function savePlan(coach: boolean, plan: Plan): Promise<Plan> {
    const { id, ...body } = plan;
    return (await request(coach, id ? 'PUT' : 'POST', id ? `/${encodeURIComponent(id)}` : '', body))
        .plan;
}

export async function deletePlan(coach: boolean, id: string) {
    await request(coach, 'DELETE', `/${encodeURIComponent(id)}`);
}

// ---- Drawing ---------------------------------------------------------------------

// Pins a trip passes close to, in the order it reaches them.
export function tripVisits(trip: PlanTrip, pins: PlanPin[], within = 150) {
    const visits: number[] = [];
    for (const p of trip.points) {
        for (const pin of pins) {
            if (Math.hypot(pin.x - p.x, pin.z - p.z) > within) continue;
            if (visits[visits.length - 1] != pin.number) visits.push(pin.number);
        }
    }
    return visits;
}

export function pinRadius(unit: number) {
    return 13 * unit;
}

function arrow(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    size: number
) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    ctx.beginPath();
    ctx.moveTo(mx + Math.cos(angle) * size, my + Math.sin(angle) * size);
    ctx.lineTo(mx + Math.cos(angle + 2.5) * size, my + Math.sin(angle + 2.5) * size);
    ctx.lineTo(mx + Math.cos(angle - 2.5) * size, my + Math.sin(angle - 2.5) * size);
    ctx.closePath();
    ctx.fill();
}

// ---- Labels ------------------------------------------------------------------------

// A label's box on the canvas, in pixels: a mission pin's name or a trip's name.
export interface LabelBox {
    kind: 'pin' | 'trip';
    index: number;
    x: number;
    y: number;
    w: number;
    h: number;
}

type Box = { x: number; y: number; w: number; h: number };

function overlaps(a: Box, b: Box) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function inside(box: Box, x: number, y: number) {
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}

// How many times the trips' lines run through a box (sampled along each line).
function pathHits(box: Box, lines: number[][][], step: number) {
    let hits = 0;
    for (const points of lines) {
        for (let i = 1; i < points.length; i++) {
            const [x1, y1] = points[i - 1];
            const [x2, y2] = points[i];
            const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / step));
            for (let k = 0; k <= n; k++) {
                if (inside(box, x1 + ((x2 - x1) * k) / n, y1 + ((y2 - y1) * k) / n)) {
                    hits++;
                    break;
                }
            }
        }
    }
    return hits;
}

function labelFont(unit: number) {
    return `600 ${12 * unit}px system-ui, sans-serif`;
}

// What a label is attached to: a pin, or a trip's first point.
interface LabelItem {
    kind: 'pin' | 'trip';
    index: number;
    text: string;
    color: string;
    // The point on the canvas, and how big its dot is.
    cx: number;
    cy: number;
    r: number;
    labelAt?: { dx: number; dz: number };
}

function labelItems(
    view: MatView,
    plan: Pick<Plan, 'pins' | 'trips' | 'tripKey'>,
    unit: number
): LabelItem[] {
    const pins: LabelItem[] = plan.pins
        .map((pin, index) => ({ pin, index }))
        .filter(({ pin }) => pin.label)
        .sort((a, b) => a.pin.number - b.pin.number)
        .map(({ pin, index }) => ({
            kind: 'pin',
            index,
            text: pin.label,
            color: '#111827',
            cx: px(view, pin.x),
            cy: pz(view, pin.z),
            r: pinRadius(unit),
            labelAt: pin.labelAt
        }));
    const trips: LabelItem[] = plan.tripKey
        ? []
        : plan.trips.flatMap((trip, index) =>
              trip.points.length == 0
                  ? []
                  : [
                        {
                            kind: 'trip' as const,
                            index,
                            text: trip.name || `Trip ${index + 1}`,
                            color: trip.color,
                            cx: px(view, trip.points[0].x),
                            cy: pz(view, trip.points[0].z),
                            r: tripBadgeRadius(unit),
                            labelAt: trip.labelAt
                        }
                    ]
          );
    return [...pins, ...trips];
}

/**
 * Place the labels of the pins and (unless they're in the key) the trips: a
 * label a student dragged stays where they put it, and the others try spots
 * around their point, nearest first, and take the first one that doesn't cover
 * another label, a pin, a trip line or the map's edge.
 */
export function layoutLabels(
    ctx: CanvasRenderingContext2D,
    view: MatView,
    plan: Pick<Plan, 'pins' | 'trips' | 'tripKey'>,
    unit = 1
): LabelBox[] {
    const mapW = view.width * view.scale;
    const mapH = view.height * view.scale;
    const edge = 2 * unit;
    const pr = pinRadius(unit);
    const g = 4 * unit;
    const h = 18 * unit;
    ctx.font = labelFont(unit);
    const lines = plan.trips.map((t) => t.points.map((p) => [px(view, p.x), pz(view, p.z)]));
    const pinBoxes = plan.pins.map((p) => ({
        x: px(view, p.x) - pr,
        y: pz(view, p.z) - pr,
        w: 2 * pr,
        h: 2 * pr
    }));
    const clamp = (b: Box): Box => ({
        ...b,
        x: Math.max(edge, Math.min(b.x, mapW - edge - b.w)),
        y: Math.max(edge, Math.min(b.y, mapH - edge - b.h))
    });
    const placed: LabelBox[] = [];
    // Dragged labels first, so the others keep out of their way.
    const items = labelItems(view, plan, unit).sort(
        (a, b) => Number(!a.labelAt) - Number(!b.labelAt)
    );
    for (const item of items) {
        const { cx, cy, r } = item;
        const w = ctx.measureText(item.text).width + 10 * unit;
        const id = { kind: item.kind, index: item.index };
        if (item.labelAt) {
            const mx = cx + item.labelAt.dx * view.scale;
            const my = cy + item.labelAt.dz * view.scale;
            placed.push({ ...id, ...clamp({ x: mx - w / 2, y: my - h / 2, w, h }) });
            continue;
        }
        let best: { box: Box; score: number } | undefined;
        search: for (const d of [0, 16, 36, 64, 100].map((v) => v * unit)) {
            const near = r + g + d;
            const diag = (r + d) * 0.75;
            const spots: Box[] = [
                { x: cx + near, y: cy - h / 2, w, h },
                { x: cx - near - w, y: cy - h / 2, w, h },
                { x: cx - w / 2, y: cy - near - h, w, h },
                { x: cx - w / 2, y: cy + near, w, h },
                { x: cx + diag, y: cy - diag - h, w, h },
                { x: cx - diag - w, y: cy - diag - h, w, h },
                { x: cx + diag, y: cy + diag, w, h },
                { x: cx - diag - w, y: cy + diag, w, h }
            ];
            for (const spot of spots) {
                // Judge the spot where it would really go, pushed inside the map,
                // so a label pushed in from the edge doesn't land on another one.
                const box = clamp(spot);
                const shift = Math.hypot(box.x - spot.x, box.y - spot.y);
                const covers =
                    placed.filter((b) => overlaps(b, box)).length +
                    pinBoxes.filter((b) => overlaps(b, box)).length;
                const hits = pathHits(box, lines, 4 * unit);
                // A label may cover a bit of line rather than move far away.
                const score = covers * 1000 + hits * 4 + ((d + shift) / unit) * 0.08;
                if (!best || score < best.score) best = { box, score };
                if (covers + hits == 0 && shift == 0) break search;
            }
        }
        placed.push({ ...id, ...clamp(best!.box) });
    }
    return placed;
}

// Where a label is attached: its pin, or its trip's first point.
export function labelAnchor(
    plan: Pick<Plan, 'pins' | 'trips'>,
    label: Pick<LabelBox, 'kind' | 'index'>
): PlanPoint {
    return label.kind == 'pin' ? plan.pins[label.index] : plan.trips[label.index].points[0];
}

// The label's center in mm from its pin or trip start, for saving where a student dragged it.
export function labelOffset(view: MatView, pin: PlanPoint, box: Box) {
    return {
        dx: Math.round((box.x + box.w / 2 - px(view, pin.x)) / view.scale),
        dz: Math.round((box.y + box.h / 2 - pz(view, pin.z)) / view.scale)
    };
}

function nearestOnBox(box: Box, x: number, y: number) {
    return [
        Math.max(box.x, Math.min(x, box.x + box.w)),
        Math.max(box.y, Math.min(y, box.y + box.h))
    ];
}

/**
 * Draw the trips and pins on a mat picture. `unit` scales lines and text, 1 on
 * screen and larger for a print-size picture. `active` is the trip being drawn.
 */
export function drawPlan(
    ctx: CanvasRenderingContext2D,
    view: MatView,
    plan: Pick<Plan, 'pins' | 'trips' | 'tripKey'>,
    unit = 1,
    active?: number
): LabelBox[] {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    plan.trips.forEach((trip, t) => {
        const points = trip.points.map((p) => [px(view, p.x), pz(view, p.z)]);
        if (points.length == 0) return;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 7 * unit;
        ctx.beginPath();
        points.forEach(([x, y], i) => (i == 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
        ctx.strokeStyle = trip.color;
        ctx.lineWidth = (t == active ? 4 : 3) * unit;
        ctx.setLineDash(tripDash(t, unit));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = trip.color;
        for (let i = 1; i < points.length; i++) {
            const [x1, y1] = points[i - 1];
            const [x2, y2] = points[i];
            if (Math.hypot(x2 - x1, y2 - y1) > 30 * unit) arrow(ctx, x1, y1, x2, y2, 7 * unit);
        }
        points.forEach(([x, y], i) => {
            if (i == 0) return;
            ctx.beginPath();
            ctx.arc(x, y, 4 * unit, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.strokeStyle = trip.color;
            ctx.lineWidth = 2 * unit;
            ctx.stroke();
        });
        // The trip's number where it starts.
        const [sx, sy] = points[0];
        ctx.beginPath();
        ctx.arc(sx, sy, tripBadgeRadius(unit), 0, Math.PI * 2);
        ctx.fillStyle = trip.color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 * unit;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${11 * unit}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(t + 1), sx, sy + 0.5 * unit);
    });
    const r = pinRadius(unit);
    const labels = layoutLabels(ctx, view, plan, unit);
    const items = labelItems(view, plan, unit);
    const itemOf = (box: LabelBox) =>
        items.find((i) => i.kind == box.kind && i.index == box.index)!;
    // A thin line from a point to a label that had to move away from it.
    for (const box of labels) {
        const { cx: x, cy: y, r: dot, color } = itemOf(box);
        const [nx, ny] = nearestOnBox(box, x, y);
        const dist = Math.hypot(nx - x, ny - y);
        if (dist <= dot + 8 * unit) continue;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 * unit;
        ctx.beginPath();
        ctx.moveTo(x + ((nx - x) / dist) * dot, y + ((ny - y) / dist) * dot);
        ctx.lineTo(nx, ny);
        ctx.stroke();
    }
    for (const pin of plan.pins) {
        const x = px(view, pin.x);
        const y = pz(view, pin.z);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#111827';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5 * unit;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${14 * unit}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(pin.number), x, y + 0.5 * unit);
    }
    for (const box of labels) {
        const { text, color } = itemOf(box);
        ctx.fillStyle = '#ffffffee';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 * unit;
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.w, box.h, 4 * unit);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = labelFont(unit);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, box.x + 5 * unit, box.y + box.h / 2 + 0.5 * unit);
    }
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    return labels;
}
