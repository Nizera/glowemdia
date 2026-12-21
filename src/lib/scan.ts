/**
 * Análise cosmética no aparelho, por heurísticas de pixels em regiões
 * proporcionais do rosto. A foto nunca sai do navegador: esta função só
 * recebe os pixels já lidos localmente e devolve notas 0–100
 * (maior = melhor), idade aparente conservadora e prioridades.
 * Estimativa cosmética; não diagnostica nem substitui dermatologista.
 */

export interface ScanScores {
  olheiras: number;
  manchas: number;
  vermelhidao: number;
  uniformidade: number;
  textura: number;
  oleosidade: number;
  linhas: number;
}

export interface ScanAnalysis {
  apparentAge: number;
  scores: ScanScores;
  priorities: string[];
  faceFound: boolean;
}

interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function regionStats(img: Pixels, x0: number, y0: number, x1: number, y1: number) {
  let n = 0, r = 0, g = 0, b = 0, lum = 0, lum2 = 0, red = 0, bright = 0, skin = 0, edge = 0;
  const sx = Math.floor(img.width * x0), ex = Math.floor(img.width * x1);
  const sy = Math.floor(img.height * y0), ey = Math.floor(img.height * y1);
  let prevLum = -1;
  for (let y = sy; y < ey; y += 2) {
    for (let x = sx; x < ex; x += 2) {
      const i = (y * img.width + x) * 4;
      const R = img.data[i], G = img.data[i + 1], B = img.data[i + 2];
      const L = 0.299 * R + 0.587 * G + 0.114 * B;
      n++; r += R; g += G; b += B; lum += L; lum2 += L * L;
      if (R > G + 18 && R > B + 25) red++;
      if (L > 215) bright++;
      // Pele em tons variados: R>=G>=B com saturação moderada.
      if (R > 60 && R >= G && G >= B - 12 && R - B > 18 && R - B < 130) skin++;
      if (prevLum >= 0) edge += Math.abs(L - prevLum);
      prevLum = L;
    }
  }
  if (n === 0) return { lum: 0, sd: 0, red: 0, bright: 0, skin: 0, edge: 0, r: 0, g: 0, b: 0 };
  const mean = lum / n;
  return {
    lum: mean,
    sd: Math.sqrt(Math.max(0, lum2 / n - mean * mean)),
    red: red / n, bright: bright / n, skin: skin / n,
    edge: edge / n, r: r / n, g: g / n, b: b / n,
  };
}

// Piso conservador: nota extrema destrói credibilidade e não ajuda a priorizar.
const clampScore = (v: number) => Math.max(28, Math.min(98, Math.round(v)));

export function analyzeFace(img: Pixels, informedAge: number): ScanAnalysis {
  const face = regionStats(img, 0.22, 0.12, 0.78, 0.88);
  const forehead = regionStats(img, 0.34, 0.16, 0.66, 0.34);
  const underEyes = regionStats(img, 0.3, 0.42, 0.7, 0.54);
  const cheeks = regionStats(img, 0.24, 0.5, 0.76, 0.72);
  const nose = regionStats(img, 0.44, 0.48, 0.56, 0.66);
  const chin = regionStats(img, 0.38, 0.74, 0.62, 0.88);

  const faceFound = face.skin > 0.22;
  const scores: ScanScores = {
    olheiras: clampScore(100 - Math.max(0, cheeks.lum - underEyes.lum) * 1.7 - underEyes.sd * 0.35),
    manchas: clampScore(100 - cheeks.sd * 0.85 - Math.abs(cheeks.lum - forehead.lum) * 0.55),
    vermelhidao: clampScore(100 - (cheeks.red + nose.red) * 24),
    uniformidade: clampScore(100 - face.sd * 0.95),
    textura: clampScore(100 - cheeks.edge * 2.2),
    oleosidade: clampScore(100 - (forehead.bright + nose.bright) * 160),
    linhas: clampScore(100 - forehead.edge * 2.6 - Math.max(0, informedAge - 30) * 0.7),
  };
  const labels: Record<keyof ScanScores, string> = {
    olheiras: "Olhar descansado",
    manchas: "Manchas",
    vermelhidao: "Calma e vermelhidão",
    uniformidade: "Uniformidade do tom",
    textura: "Textura",
    oleosidade: "Oleosidade",
    linhas: "Linhas de expressão",
  };
  const priorities = (Object.entries(scores) as Array<[keyof ScanScores, number]>)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3)
    .map(([key]) => labels[key]);
  const average =
    Object.values(scores).reduce((sum, v) => sum + v, 0) / Object.values(scores).length;
  // Idade aparente conservadora e determinística: mesma foto, mesmo número.
  const delta = Math.round((72 - average) / 6);
  const apparentAge = Math.max(18, Math.min(85, informedAge + Math.max(-4, Math.min(8, delta))));
  void chin;
  return { apparentAge, scores, priorities, faceFound };
}

export const SCORE_LABELS: Record<keyof ScanScores, string> = {
  olheiras: "Olhar descansado",
  manchas: "Manchas",
  vermelhidao: "Calma e vermelhidão",
  uniformidade: "Uniformidade do tom",
  textura: "Textura",
  oleosidade: "Oleosidade",
  linhas: "Linhas de expressão",
};
