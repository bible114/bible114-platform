// 완독 증서를 캔버스에 그린다. 화면에 보이는 것과 내려받는 이미지가 같다.
// 바이블114와 성서교회 앱이 같은 파일을 쓴다. 한쪽을 고치면 다른 쪽도 같이 고칠 것.
const WIDTH = 1080;
const LEFT = 132;
const RIGHT = WIDTH - LEFT;
const CENTER = WIDTH / 2;
const SERIF = '"Noto Serif KR", "Nanum Myeongjo", AppleMyungjo, serif';
const SANS = 'Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

const FONT_LINKS = [
    ['Noto+Serif+KR', 'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600;700&display=swap'],
    ['pretendard', 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.min.css'],
];

const loadStylesheet = ([key, href]) => {
    if (document.querySelector(`link[rel="stylesheet"][href*="${key}"]`)) return Promise.resolve();
    return new Promise((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        link.onload = resolve;
        link.onerror = resolve;
        document.head.appendChild(link);
    });
};

// 증서에 쓰는 글자만 받는다. 느리거나 막힌 곳에서는 6초 뒤 휴대폰 기본 글꼴로 그린다.
const loadFonts = async (text) => {
    await Promise.all(FONT_LINKS.map(loadStylesheet));
    await Promise.all([`500 32px ${SERIF}`, `700 32px ${SERIF}`, `500 32px ${SANS}`, `600 32px ${SANS}`]
        .map(font => document.fonts.load(font, text)));
};

const loadLogo = (src) => new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
});

const box = (c, x, y, w, h, r) => {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
    c.fill();
};

const drawBooks = (c, rounds, theme) => {
    const rows = rounds > 15 ? 2 : 1;
    const perRow = Math.ceil(rounds / rows);
    const height = rows === 2 ? 62 : 92;
    const slot = Math.min(rows === 2 ? 43 : 51, (RIGHT - LEFT) / perRow);
    const width = slot * 0.82;
    const top = rows === 2 ? 526 : 562;
    for (let i = 0; i < rounds; i += 1) {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, rounds - row * perRow);
        const x = CENTER - (inRow * slot) / 2 + (i % perRow) * slot + (slot - width) / 2;
        const y = top + row * (height + 12);
        c.fillStyle = theme.accent;
        box(c, x, y, width, height, Math.min(4, width / 4));
        c.fillStyle = theme.band;
        c.fillRect(x, y + height * 0.2, width, height * 0.045);
        c.fillRect(x, y + height * 0.8, width, height * 0.045);
    }
};

const draw = (cert, theme, logo) => {
    const rows = [
        ['성경', cert.bible],
        ['읽은 날', cert.daysRead ? `${cert.daysRead}일` : ''],
        ['기간', cert.period],
    ].filter(([, value]) => value);
    const months = cert.months && cert.months.some(count => count > 0) ? cert.months : null;
    const rowsEnd = 856 + rows.length * 74;
    const messageY = months ? rowsEnd + 258 : rowsEnd + 40;

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = messageY + 184;
    const c = canvas.getContext('2d');
    c.textBaseline = 'alphabetic';

    const write = (text, x, y, font, color, align = 'center') => {
        c.font = font;
        c.fillStyle = color;
        c.textAlign = align;
        c.fillText(text, x, y);
    };
    // 긴 이름이나 긴 교회 이름은 칸에 맞게 줄인다.
    const fit = (text, weight, size, family, maxWidth) => {
        c.font = `${weight} ${size}px ${family}`;
        const width = c.measureText(text).width;
        return `${weight} ${width > maxWidth ? Math.floor(size * maxWidth / width) : size}px ${family}`;
    };
    const line = (y, color, width) => {
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        c.moveTo(LEFT, y);
        c.lineTo(RIGHT, y);
        c.stroke();
    };

    c.fillStyle = theme.paper;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.strokeStyle = theme.accent;
    c.lineWidth = 5;
    c.strokeRect(44, 44, WIDTH - 88, canvas.height - 88);
    c.lineWidth = 1.5;
    c.strokeRect(58, 58, WIDTH - 116, canvas.height - 116);

    write(String(cert.year), CENTER, 156, `600 34px ${SANS}`, theme.accent);
    write('성경 완독 증서', CENTER, 246, `700 74px ${SERIF}`, theme.ink);
    if (cert.group) write(cert.group, CENTER, 352, fit(cert.group, 500, 34, SANS, RIGHT - LEFT), theme.muted);
    write(cert.name, CENTER, cert.group ? 480 : 440, fit(cert.name, 700, 116, SERIF, RIGHT - LEFT), theme.ink);
    drawBooks(c, cert.rounds, theme);
    write(`${cert.rounds}독`, CENTER, 762, `700 84px ${SERIF}`, theme.accent);

    rows.forEach(([label, value], index) => {
        const y = 856 + index * 74;
        write(label, LEFT, y, `500 32px ${SANS}`, theme.muted, 'left');
        write(value, RIGHT, y, fit(value, 600, 36, SANS, RIGHT - LEFT - 160), theme.ink, 'right');
        line(y + 24, theme.line, 1.5);
    });

    if (months) {
        const base = rowsEnd + 138;
        const max = Math.max(...months);
        const slot = (RIGHT - LEFT) / 12;
        write('달마다 읽은 분량', LEFT, rowsEnd + 6, `500 26px ${SANS}`, theme.muted, 'left');
        months.forEach((count, index) => {
            const height = count > 0 ? Math.max(5, (count / max) * 92) : 0;
            const x = LEFT + slot * (index + 0.5);
            c.fillStyle = theme.ink;
            c.fillRect(x - 17, base - height, 34, height);
            write(`${index + 1}월`, x, base + 34, `500 24px ${SANS}`, theme.muted);
        });
        line(base, theme.ink, 1.5);
    }

    write(theme.message, CENTER, messageY, `500 32px ${SERIF}`, theme.ink);

    const issuerFont = `700 38px ${SERIF}`;
    c.font = issuerFont;
    const logoHeight = 60;
    const logoWidth = logo ? logo.width * logoHeight / logo.height : 0;
    const start = CENTER - (logoWidth + 16 + c.measureText(theme.issuer).width) / 2;
    if (logo) c.drawImage(logo, start, messageY + 36, logoWidth, logoHeight);
    write(theme.issuer, start + logoWidth + 16, messageY + 82, issuerFont, theme.ink, 'left');
    return canvas;
};

export const renderCertificate = async (cert, theme) => {
    const text = `${cert.name}${cert.group}${cert.bible}${theme.message}${theme.issuer}성경 완독 증서읽은날기간달마다분량월일.–()0123456789`;
    const [logo] = await Promise.all([
        loadLogo(theme.logo),
        Promise.race([loadFonts(text).catch(() => {}), new Promise(resolve => setTimeout(resolve, 6000))]),
    ]);
    return draw(cert, theme, logo);
};
