import React from 'react';

export type AmenityIconKey =
  | 'pool'
  | 'kids_pool'
  | 'clubhouse'
  | 'kids_play'
  | 'jogging'
  | 'senior'
  | 'squash'
  | 'cricket'
  | 'tennis'
  | 'spa'
  | 'library'
  | 'retail'
  | 'basketball'
  | 'banquet'
  | 'business'
  | 'gym'
  | 'yoga'
  | 'cinema'
  | 'indoor_games'
  | 'ev'
  | 'garden'
  | 'security'
  | 'lift'
  | 'concierge'
  | 'skating'
  | 'solar'
  | 'bbq'
  | 'pet'
  | 'parking'
  | 'default';

export function resolveAmenityIconKey(name: string): AmenityIconKey {
  const n = name.toLowerCase();

  if (/\bkid'?s?\s*pool\b|\btoddler'?s?\s*pool\b|\bbaby\s*pool\b/.test(n)) {
    return 'kids_pool';
  }
  if (/\bswimming\b|\bpool\b|\blap\b|\bplunge\b|\baqua\b/.test(n)) {
    return 'pool';
  }
  if (/\bclub\s*house\b|\bclubhouse\b|\bclub\b/.test(n)) {
    return 'clubhouse';
  }
  if (/\bkid'?s?\b|\bchild|\bplay\s*area\b|\btot\s*lot\b|\bcreche\b|\bdaycare\b/.test(n)) {
    return 'kids_play';
  }
  if (/\bjogging\b|\bwalking\b|\btrack\b|\bsky\s*bridge\b|\breflexology\b|\btrail\b/.test(n)) {
    return 'jogging';
  }
  if (/\bsenior\b|\belderly\b|\bsit[-\s]?out\b|\bgazebo\b|\bseating\b/.test(n)) {
    return 'senior';
  }
  if (/\bsquash\b|\bpadel\b/.test(n)) {
    return 'squash';
  }
  if (/\bcricket\b|\bnets?\b/.test(n)) {
    return 'cricket';
  }
  if (/\bbasketball\b/.test(n)) {
    return 'basketball';
  }
  if (/\btennis\b|\bbadminton\b|\bshuttle\b|\bpickleball\b|\bvolleyball\b|\bfutsal\b|\bsports?\s*court\b|\bmulti[-\s]?purpose\s*court\b/.test(n)) {
    return 'tennis';
  }
  if (/\bspa\b|\bsauna\b|\bsteam\b|\bjacuzzi\b|\bsalon\b|\bwellness\b|\bmassage\b/.test(n)) {
    return 'spa';
  }
  if (/\blibrary\b|\breading\b|\bstudy\b|\bbook\b/.test(n)) {
    return 'library';
  }
  if (/\bretail\b|\bshop\b|\bsuper\s*market\b|\bstore\b|\bgrocery\b|\bpharmacy\b|\bclinic\b|\batm\b/.test(n)) {
    return 'retail';
  }
  if (/\bbanquet\b|\bparty\b|\bmultipurpose\b|\bcelebration\b|\bevent\b|\bhall\b/.test(n)) {
    return 'banquet';
  }
  if (/\bbusiness\b|\bco[-\s]?work\b|\bcowork\b|\bconference\b|\bmeeting\b|\bwork\s*space\b/.test(n)) {
    return 'business';
  }
  if (/\bgym\b|\bfitness\b|\bworkout\b|\baerobics\b|\bcrossfit\b/.test(n)) {
    return 'gym';
  }
  if (/\byoga\b|\bmeditation\b|\bzen\b|\bprana\b/.test(n)) {
    return 'yoga';
  }
  if (/\btheater\b|\btheatre\b|\bcinema\b|\bmovie\b|\bmini\s*plex\b|\bamphi/.test(n)) {
    return 'cinema';
  }
  if (/\bindoor\s*game\b|\bbilliard\b|\bsnooker\b|\btable\s*tennis\b|\bcarrom\b|\bchess\b|\bgames\b/.test(n)) {
    return 'indoor_games';
  }
  if (/\bev\b|\belectric\s*vehicle\b|\bcharg/.test(n)) {
    return 'ev';
  }
  if (/\bskating\b|\brink\b|\bcycl/.test(n)) {
    return 'skating';
  }
  if (/\bparking\b|\bcar\s*park\b|\bvisitor\s*park|\bgarage\b|\bparking\s*bay\b/.test(n)) {
    return 'parking';
  }
  if (/\bgarden\b|\bpark\b|\blandscap|\bwater\s*court\b|\bforest\b|\bbotanical\b|\bherb\b|\bgreen\b|\blawn\b/.test(n)) {
    return 'garden';
  }
  if (/\bsecurity\b|\bcctv\b|\bintercom\b|\bguard\b|\bgated\b|\bsurveillance\b/.test(n)) {
    return 'security';
  }
  if (/\belevator\b|\blift\b|\bfoyer\b/.test(n)) {
    return 'lift';
  }
  if (/\bconcierge\b|\bguest\b|\breception\b|\blobb/.test(n)) {
    return 'concierge';
  }
  if (/\bsolar\b|\brain\s*water\b|\bharvest\b|\bwaste\b|\bstp\b|\bpower\s*backup\b/.test(n)) {
    return 'solar';
  }
  if (/\bbbq\b|\bbarbeque\b|\bbarbecue\b|\bcafe\b|\bcoffee\b|\brestaurant\b|\bbistro\b/.test(n)) {
    return 'bbq';
  }
  if (/\bpet\b|\bdog\b/.test(n)) {
    return 'pet';
  }

  return 'default';
}

interface AmenityIconProps {
  amenity: string;
  className?: string;
}

const INK = '#0F172A';
const ACCENT = '#356187';

export const AmenityIcon: React.FC<AmenityIconProps> = ({
  amenity,
  className = 'w-10 h-10',
}) => {
  const key = resolveAmenityIconKey(amenity);

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {key === 'pool' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 29c2.5 2 5 2 7.5 0s5-2 7.5 0 5 2 7.5 0 5-2 7.5 0" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M5 33c2.5 2 5 2 7.5 0s5-2 7.5 0 5 2 7.5 0 5-2 7.5 0" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M10 26V14a2.5 2.5 0 0 1 5 0v12" stroke={INK} strokeWidth="1.4" />
          <path d="M10 18h5M10 22h5" stroke={INK} strokeWidth="1.3" />
          <path d="M27 12c-3.8 0-6.5 2.2-6.5 5h13c0-2.8-2.7-5-6.5-5Z" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M27 17v9" stroke={INK} strokeWidth="1.4" />
          <path d="M19 25h14" stroke={INK} strokeWidth="1.4" />
        </g>
      )}

      {key === 'kids_pool' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 27c2.5 1.8 5 1.8 7.5 0s5-1.8 7.5 0 5 1.8 7.5 0 5-1.8 7.5 0" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M5 31.5c2.5 1.8 5 1.8 7.5 0s5-1.8 7.5 0 5 1.8 7.5 0 5-1.8 7.5 0" stroke={ACCENT} strokeWidth="1.4" />
          <circle cx="15" cy="14" r="2.7" stroke={INK} strokeWidth="1.4" />
          <path d="M11 22l4-4 4 4M15 18v7" stroke={INK} strokeWidth="1.4" />
          <circle cx="28" cy="16" r="4.5" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M25.2 12.6c1.8 2 1.8 4.8 0 6.8M30.8 12.6c-1.8 2-1.8 4.8 0 6.8" stroke={ACCENT} strokeWidth="1.2" />
        </g>
      )}

      {key === 'clubhouse' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 31h28" stroke={INK} strokeWidth="1.5" />
          <path d="M9 31V19h22v12" stroke={INK} strokeWidth="1.4" />
          <path d="M13 19v-3a7 7 0 0 1 14 0v3" stroke={INK} strokeWidth="1.4" />
          <circle cx="20" cy="14" r="2.5" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M17 31v-6a3 3 0 0 1 6 0v6" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M12 23h2.5M12 26.5h2.5M25.5 23H28M25.5 26.5H28" stroke={INK} strokeWidth="1.3" />
          <path d="M7 19h26" stroke={INK} strokeWidth="1.5" />
        </g>
      )}

      {key === 'kids_play' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 31h28" stroke={INK} strokeWidth="1.4" />
          <path d="M14 14l4-4 4 4" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M15 14v17M21 14v17M15 21h6" stroke={INK} strokeWidth="1.4" />
          <path d="M15 21c-2.5 0-4 2.5-5.5 6.5L8 31" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M21 17h11M32 17v14" stroke={INK} strokeWidth="1.4" />
          <path d="M25 17v8M28.5 17v8M24 25h5.5" stroke={ACCENT} strokeWidth="1.3" />
        </g>
      )}

      {key === 'jogging' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="23.5" cy="9.5" r="2.6" fill={INK} />
          <path d="M16 16.5l4.5-2.5 4.2 3.2 4.3-1.2" stroke={INK} strokeWidth="2.1" />
          <path d="M20.5 14l-1.5 7.5 5.2 3.5-1.2 6" stroke={INK} strokeWidth="2.1" />
          <path d="M19 21.5l-4.5 4.5-4.5-.5" stroke={INK} strokeWidth="2.1" />
          <path d="M6 14h6M5 18h5M7 22h4" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M6 32.5h28" stroke={INK} strokeWidth="1.4" />
        </g>
      )}

      {key === 'senior' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="14" cy="12" r="2.3" stroke={INK} strokeWidth="1.4" />
          <path d="M12.5 15.5v8h4.5v6.5" stroke={INK} strokeWidth="1.5" />
          <path d="M10 19v11" stroke={INK} strokeWidth="1.3" />
          <path d="M21.5 29c3.2 1.8 6.8 1.5 9.5-.8" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M22.5 19l1.5 6.5h6" stroke={INK} strokeWidth="1.4" />
          <circle cx="26.5" cy="13.5" r="2.2" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M25 16.5l1.5 6h4l1 5" stroke={ACCENT} strokeWidth="1.4" />
        </g>
      )}

      {key === 'squash' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 10h22l4 19H5l4-19Z" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M9 10v13h22V10" stroke={ACCENT} strokeWidth="1.2" />
          <path d="M9 23l-4 6M31 23l4 6M20 10v19M9 16.5h22" stroke={ACCENT} strokeWidth="1.1" />
          <path d="M13 23v-4h14v4" stroke={INK} strokeWidth="1.3" />
          <path d="M11 26h18" stroke={ACCENT} strokeWidth="1.2" />
        </g>
      )}

      {key === 'cricket' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 28V11a2 2 0 0 1 2-2h18a2 2 0 0 1 2 2v17" stroke={INK} strokeWidth="1.5" />
          <path d="M9 11l3 3h16l3-3M12 14v12h16V14" stroke={INK} strokeWidth="1.1" />
          <path d="M9 28c3.5 2 8.5 2.5 11 2.5s7.5-.5 11-2.5" stroke={INK} strokeWidth="1.3" />
          <circle cx="20" cy="27.5" r="4.8" fill="#FFFFFF" stroke={INK} strokeWidth="1.5" />
          <path d="M17 24.3c2 2.2 4 4.2 6 6.4" stroke={ACCENT} strokeWidth="1.3" strokeDasharray="1.5 1.5" />
        </g>
      )}

      {key === 'tennis' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="6" y="11" width="28" height="18" rx="1" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M6 14.5h28M6 25.5h28" stroke={ACCENT} strokeWidth="1.2" />
          <path d="M12.5 14.5v11M27.5 14.5v11M12.5 20h15" stroke={ACCENT} strokeWidth="1.2" />
          <path d="M20 9.5v21" stroke={INK} strokeWidth="1.6" />
        </g>
      )}

      {key === 'basketball' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="6" y="10" width="28" height="20" rx="1" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M20 10v20" stroke={ACCENT} strokeWidth="1.3" />
          <circle cx="20" cy="20" r="3.5" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M6 16h5a4 4 0 0 1 0 8H6" stroke={INK} strokeWidth="1.3" />
          <path d="M34 16h-5a4 4 0 0 0 0 8h5" stroke={INK} strokeWidth="1.3" />
        </g>
      )}

      {key === 'spa' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 18c2.5 0 3.5 5 6 5h16a2 2 0 0 1 0 4H14c-4.5 0-6.5-5.5-8-7.5a1.2 1.2 0 0 1 2-1.5Z" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M15 27l-2 4M28 27l2 4" stroke={INK} strokeWidth="1.4" />
          <path d="M18 17v-3h9a2 2 0 0 1 2 2v1h-11Z" stroke={INK} strokeWidth="1.3" />
          <path d="M20 11c0-1.5 1.5-2 1.5-3.5M24.5 11c0-1.5 1.5-2 1.5-3.5" stroke={ACCENT} strokeWidth="1.3" />
        </g>
      )}

      {key === 'library' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 12h19a2 2 0 0 1 0 4H9v-4Z" stroke={INK} strokeWidth="1.4" />
          <path d="M11 18h20v4H11a2 2 0 0 1 0-4Z" stroke={INK} strokeWidth="1.4" />
          <path d="M9 24h19a2 2 0 0 1 0 4H9v-4Z" stroke={INK} strokeWidth="1.4" />
          <path d="M13 12v4M25 18v4M14 24v4" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M9 12a2 2 0 0 0 0 4M28 24a2 2 0 0 1 0 4" stroke={INK} strokeWidth="1.4" />
        </g>
      )}

      {key === 'retail' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 16l2-6h22l2 6" stroke={INK} strokeWidth="1.4" />
          <path d="M7 16c0 2 2.6 2 3.2 0 .6 2 3.2 2 3.8 0 .6 2 3.2 2 3.8 0 .6 2 3.2 2 3.8 0 .6 2 3.2 2 3.8 0 .6 2 3.2 2 3.8 0 .6 2 3.8 2 3.8 0" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M9 18v13h22V18" stroke={INK} strokeWidth="1.4" />
          <circle cx="23" cy="22.5" r="2" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M19.5 29v-2.5a3.5 3.5 0 0 1 7 0V29" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M12 22h4v7h-4zM6 31h28" stroke={INK} strokeWidth="1.4" />
        </g>
      )}

      {key === 'banquet' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 31h26M9 31V18l11-6 11 6v13" stroke={INK} strokeWidth="1.4" />
          <path d="M15 31v-7a5 5 0 0 1 10 0v7" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M20 19.5c-1-1.3-3-.5-3 1 0 1.4 3 3 3 3s3-1.6 3-3c0-1.5-2-2.3-3-1Z" stroke={INK} strokeWidth="1.2" />
          <path d="M11 11l1-2 1 2 2 1-2 1-1 2-1-2-2-1 2-1ZM28 11l.8-1.6.8 1.6 1.6.8-1.6.8-.8 1.6-.8-1.6-1.6-.8 1.6-.8Z" stroke={ACCENT} strokeWidth="1.1" />
        </g>
      )}

      {key === 'business' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 31h26M10 31V18h20v13" stroke={INK} strokeWidth="1.4" />
          <path d="M8 18l2-5h20l2 5" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M17 31v-6h6v6" stroke={INK} strokeWidth="1.4" />
          <path d="M13 21h2v3h-2zM25 21h2v3h-2z" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M16 13v-3M14 9a4 4 0 0 1 4 0" stroke={ACCENT} strokeWidth="1.3" />
        </g>
      )}

      {key === 'gym' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 20h20" stroke={INK} strokeWidth="2.2" />
          <rect x="6" y="14" width="3.5" height="12" rx="1" stroke={INK} strokeWidth="1.5" />
          <rect x="30.5" y="14" width="3.5" height="12" rx="1" stroke={INK} strokeWidth="1.5" />
          <rect x="10.5" y="16" width="2.5" height="8" rx="0.8" stroke={ACCENT} strokeWidth="1.4" />
          <rect x="27" y="16" width="2.5" height="8" rx="0.8" stroke={ACCENT} strokeWidth="1.4" />
        </g>
      )}

      {key === 'yoga' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="20" cy="11" r="2.6" stroke={INK} strokeWidth="1.5" />
          <path d="M20 15v8M14 19l6-2.5 6 2.5" stroke={INK} strokeWidth="1.5" />
          <path d="M12 27c2.5-2.5 5-3 8-3s5.5.5 8 3c-2.5 1.5-5.5 2-8 2s-5.5-.5-8-2Z" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M8 32h24" stroke={ACCENT} strokeWidth="1.4" />
        </g>
      )}

      {key === 'cinema' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="8" y="9" width="24" height="13" rx="1.5" stroke={INK} strokeWidth="1.5" />
          <path d="M18 13l5 2.5-5 2.5v-5Z" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M10 26h4v5h-4zM18 26h4v5h-4zM26 26h4v5h-4z" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M7 31h26" stroke={INK} strokeWidth="1.4" />
        </g>
      )}

      {key === 'indoor_games' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="15.5" cy="17.5" r="7" stroke={INK} strokeWidth="1.5" />
          <path d="M11 23l-3.5 6.5 2 1 3.5-6.5" stroke={ACCENT} strokeWidth="1.5" />
          <circle cx="27.5" cy="24.5" r="4.5" stroke={ACCENT} strokeWidth="1.5" />
          <circle cx="27.5" cy="24.5" r="1.5" fill={INK} />
        </g>
      )}

      {key === 'ev' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="10" width="14" height="21" rx="2" stroke={INK} strokeWidth="1.5" />
          <path d="M6 31h20" stroke={INK} strokeWidth="1.5" />
          <path d="M16.5 14.5l-2.5 4h3.5l-2 4" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M23 17h4a3 3 0 0 1 3 3v7a2 2 0 0 1-2 2h-1" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M27 14v3M30 14v3" stroke={INK} strokeWidth="1.4" />
        </g>
      )}

      {key === 'skating' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="20" cy="25" rx="13" ry="5.5" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M14 23l1.5-8h5l2 5h4.5v3H14Z" stroke={INK} strokeWidth="1.4" />
          <circle cx="16" cy="25" r="1.6" fill={INK} />
          <circle cx="24" cy="25" r="1.6" fill={INK} />
        </g>
      )}

      {key === 'garden' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 29V19M14 10c-3.5 0-5.5 2.5-5.5 5.5S11 20 14 20s5.5-1.5 5.5-4.5S17.5 10 14 10Z" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M26 29v-7M26 14c-2.5 0-4 1.8-4 4s1.5 4 4 4 4-1.8 4-4-1.5-4-4-4Z" stroke={INK} strokeWidth="1.4" />
          <path d="M6 29h28" stroke={INK} strokeWidth="1.5" />
        </g>
      )}

      {key === 'security' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 8l10 4v7c0 6.5-4.2 11.2-10 13-5.8-1.8-10-6.5-10-13v-7l10-4Z" stroke={INK} strokeWidth="1.5" />
          <path d="M16 19.5l2.8 2.8L25 16" stroke={ACCENT} strokeWidth="1.7" />
        </g>
      )}

      {key === 'lift' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="10" width="22" height="21" rx="1.5" stroke={INK} strokeWidth="1.5" />
          <path d="M20 15v16M13 15h14v16H13V15Z" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M17 12.5l1.5-1.5 1.5 1.5M21 11.5l1.5 1.5 1.5-1.5" stroke={INK} strokeWidth="1.2" />
        </g>
      )}

      {key === 'concierge' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 26a11 11 0 0 1 22 0H9Z" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M20 15v-3M17 12h6M7 29h26" stroke={INK} strokeWidth="1.5" />
        </g>
      )}

      {key === 'solar' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="20" cy="13" r="4" stroke={ACCENT} strokeWidth="1.5" />
          <path d="M20 6v2M13 13h2M25 13h2M14.8 8.2l1.4 1.4M25.2 8.2l-1.4 1.4" stroke={ACCENT} strokeWidth="1.3" />
          <path d="M9 22h22l3 8H6l3-8Z" stroke={INK} strokeWidth="1.5" />
          <path d="M15 22l-1 8M25 22l1 8M7.5 26h25" stroke={INK} strokeWidth="1.2" />
        </g>
      )}

      {key === 'bbq' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 19h18a9 9 0 0 1-18 0Z" stroke={INK} strokeWidth="1.5" />
          <path d="M15 27l-2 4M25 27l2 4M20 28v3" stroke={INK} strokeWidth="1.4" />
          <path d="M15 14c0-1.5 1.5-2 1.5-3.5M20 14c0-1.5 1.5-2 1.5-3.5M25 14c0-1.5 1.5-2 1.5-3.5" stroke={ACCENT} strokeWidth="1.3" />
        </g>
      )}

      {key === 'pet' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="13" cy="15" r="2" stroke={ACCENT} strokeWidth="1.4" />
          <circle cx="18" cy="11.5" r="2" stroke={ACCENT} strokeWidth="1.4" />
          <circle cx="23.5" cy="12" r="2" stroke={ACCENT} strokeWidth="1.4" />
          <circle cx="27.5" cy="16" r="2" stroke={ACCENT} strokeWidth="1.4" />
          <path d="M20 18.5c-4 0-7 3-7 6.2 0 2 1.5 3.3 3.5 3.3 1.4 0 2.3-.5 3.5-.5s2.1.5 3.5.5c2 0 3.5-1.3 3.5-3.3 0-3.2-3-6.2-7-6.2Z" stroke={INK} strokeWidth="1.5" />
        </g>
      )}

      {key === 'parking' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="9" width="22" height="22" rx="4" stroke={INK} strokeWidth="1.5" />
          <path d="M16 25V14h5a3.5 3.5 0 0 1 0 7h-5" stroke={ACCENT} strokeWidth="1.8" />
        </g>
      )}

      {key === 'default' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x="8" y="10" width="24" height="20" rx="3" stroke={INK} strokeWidth="1.4" />
          <path d="M20 14.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5 1.6-3.3Z" stroke={ACCENT} strokeWidth="1.4" />
        </g>
      )}
    </svg>
  );
};
