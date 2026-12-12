import { GRID, type ParkConfig } from './schema.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Placeholder park map built from the data so work never waits on the Figma art (guide D3).
 * Contract the app relies on: every zone, ride, café and show has an element whose id equals its data id.
 * shortcut: flat shapes only; replace with the Figma export once it exists, keeping the same ids.
 */
export function renderParkSvg(c: ParkConfig): string {
  const nodes = new Map(c.walkways.nodes.map((n) => [n.id, n]));
  const zones = c.zones
    .map((z) => {
      const pts = z.polygon.map((p) => p.join(',')).join(' ');
      const [cx, cy] = z.polygon.reduce(
        ([ax, ay], [x, y]) => [ax + x / z.polygon.length, ay + y / z.polygon.length],
        [0, 0],
      );
      return `<g id="${z.id}" class="zone"><polygon points="${pts}" fill="${z.color}" fill-opacity="0.18" stroke="${z.color}" stroke-width="3" rx="12"/><text x="${Math.round(cx)}" y="${Math.round(cy)}" class="zone-label" text-anchor="middle">${esc(z.name)}</text></g>`;
    })
    .join('\n    ');
  const paths = c.walkways.edges
    .map(([a, b]) => {
      const p = nodes.get(a)!;
      const q = nodes.get(b)!;
      return `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`;
    })
    .join('');
  const rides = c.rides
    .map(
      (r) =>
        `<g id="${r.id}" class="ride" data-zone="${r.zoneId}"><circle cx="${r.x}" cy="${r.y}" r="16"/><text x="${r.x}" y="${r.y + 34}" text-anchor="middle">${esc(r.name)}</text></g>`,
    )
    .join('\n    ');
  const cafes = c.cafes
    .map(
      (f) =>
        `<g id="${f.id}" class="cafe" data-zone="${f.zoneId}"><rect x="${f.x - 13}" y="${f.y - 13}" width="26" height="26" rx="6"/><text x="${f.x}" y="${f.y + 30}" text-anchor="middle">${esc(f.name)}</text></g>`,
    )
    .join('\n    ');
  const shows = c.shows
    .map((s) =>
      s.route.length > 1
        ? `<polyline id="${s.id}" class="show-route" points="${s.route.map((p) => p.join(',')).join(' ')}"/>`
        : `<circle id="${s.id}" class="show-spot" cx="${s.route[0]![0]}" cy="${s.route[0]![1]}" r="10"/>`,
    )
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}" role="img" aria-labelledby="map-title">
  <title id="map-title">${esc(c.park.name)} map</title>
  <style>
    .zone-label { font: 600 22px sans-serif; fill: #444441; opacity: .7 }
    .ride circle { fill: #ffffff; stroke: #2C2C2A; stroke-width: 3 }
    .cafe rect { fill: #FAEEDA; stroke: #854F0B; stroke-width: 3 }
    .ride text, .cafe text { font: 13px sans-serif; fill: #2C2C2A }
    .walkways line { stroke: #D3D1C7; stroke-width: 14; stroke-linecap: round }
    .show-route { fill: none; stroke: #D4537E; stroke-width: 4; stroke-dasharray: 10 8 }
    .show-spot { fill: #D4537E }
  </style>
  <rect width="${GRID}" height="${GRID}" fill="#F1EFE8"/>
  <ellipse id="lake" cx="500" cy="150" rx="110" ry="110" fill="#B5D4F4"/>
  <g id="zones">
    ${zones}
  </g>
  <g id="walkways" class="walkways">${paths}</g>
  <g id="shows">
    ${shows}
  </g>
  <g id="rides">
    ${rides}
  </g>
  <g id="cafes">
    ${cafes}
  </g>
</svg>
`;
}
