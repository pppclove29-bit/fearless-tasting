/** 방 화면의 지도: 식당마다 분류 그림 핀을 세우고, 가까운 핀은 묶는다 */
import { foodIcon } from './food-icons';

interface LatLng { getLat(): number }
interface KakaoMap {
  setBounds(bounds: unknown, top?: number, right?: number, bottom?: number, left?: number): void;
  setCenter(pos: LatLng): void;
  setLevel(level: number): void;
}
interface KakaoOverlay { setMap(map: KakaoMap | null): void; setPosition(pos: LatLng): void }
export interface KakaoMaps {
  LatLng: new (lat: number, lng: number) => LatLng;
  LatLngBounds: new () => { extend(pos: LatLng): void };
  Map: new (el: HTMLElement, options: object) => KakaoMap;
  CustomOverlay: new (options: object) => KakaoOverlay;
  MarkerClusterer: new (options: object) => unknown;
  event: { addListener(target: unknown, type: string, handler: () => void): void };
}

export interface MapPlace {
  id: string;
  name: string;
  category: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface RoomMap {
  /** 고른 핀을 강조한다 (null이면 모두 해제) */
  select(id: string | null): void;
  showMyLocation(lat: number, lng: number): void;
}

export const hasCoords = (r: MapPlace) => r.latitude != null && r.longitude != null;

export function createRoomMap(
  maps: KakaoMaps,
  el: HTMLElement,
  places: MapPlace[],
  onPick: (id: string | null) => void,
): RoomMap | null {
  const located = places.filter(hasCoords);
  if (located.length === 0) return null;

  const at = (r: MapPlace) => new maps.LatLng(r.latitude!, r.longitude!);
  const map = new maps.Map(el, { center: at(located[0]), level: 4 });
  const pins = new Map<string, HTMLButtonElement>();

  const markers = located.map((r) => {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'rv-pin';
    pin.setAttribute('aria-label', r.name);
    pin.setAttribute('aria-pressed', 'false');
    pin.innerHTML = foodIcon(r.category);
    pin.addEventListener('click', () => onPick(r.id));
    pins.set(r.id, pin);
    return new maps.CustomOverlay({ content: pin, position: at(r), clickable: true });
  });

  new maps.MarkerClusterer({
    map,
    markers,
    gridSize: 44,
    minLevel: 2,
    minClusterSize: 2,
    styles: [{
      width: '44px', height: '44px', lineHeight: '44px', borderRadius: '50%', textAlign: 'center',
      background: 'var(--brand)', color: 'var(--on-brand)', fontSize: '15px', fontWeight: '700',
      boxShadow: '0 2px 8px rgba(0,0,0,0.22)',
    }],
  });

  if (located.length > 1) {
    const bounds = new maps.LatLngBounds();
    for (const r of located) bounds.extend(at(r));
    map.setBounds(bounds, 28, 28, 28, 28);
  }
  maps.event.addListener(map, 'click', () => onPick(null));

  let me: KakaoOverlay | null = null;
  return {
    select(id) {
      for (const [key, pin] of pins) pin.setAttribute('aria-pressed', String(key === id));
    },
    showMyLocation(lat, lng) {
      const pos = new maps.LatLng(lat, lng);
      if (me) {
        me.setPosition(pos);
      } else {
        const dot = document.createElement('div');
        dot.className = 'rv-my-dot';
        me = new maps.CustomOverlay({ content: dot, position: pos, zIndex: 1 });
        me.setMap(map);
      }
      map.setCenter(pos);
      map.setLevel(4);
    },
  };
}
