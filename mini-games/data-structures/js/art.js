"use strict";

G.Art = (() => {
  // 只拼接内部几何数据；不访问 DOM，也不把调用参数插入 SVG。
  const MAIN = "currentColor";
  const DARK = "#102c29";
  const GREEN = "#173b34";
  const INK = "#102735";
  const DEEP = "#071a20";
  const LIME = "#dbfb8b";
  const GOLD = "#f4cc82";
  const n = (value) => Math.round(value * 100) / 100;
  const xy = (x, y) => `${n(x)},${n(y)}`;
  const polygon = (points, fill, opacity = 1) => `<polygon points="${points.map(([x, y]) => xy(x, y)).join(" ")}" fill="${fill}" opacity="${opacity}"/>`;
  const shape = (d, fill, opacity = 1) => `<path d="${d}" fill="${fill}" opacity="${opacity}"/>`;
  const line = (d, stroke = MAIN, width = 1, opacity = 1) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" opacity="${opacity}"/>`;
  const circle = (x, y, r, fill = MAIN, opacity = 1) => `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${fill}" opacity="${opacity}"/>`;
  const ellipse = (x, y, rx, ry, fill, opacity) => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" opacity="${opacity}"/>`;
  const diamond = (x, y, w, d, fill, opacity = 1) => polygon([[x - w / 2, y], [x, y - d / 2], [x + w / 2, y], [x, y + d / 2]], fill, opacity);

  // 三层硬边投影保留透明底，不依赖滤镜、渐变或可冲突的资源标识。
  function ground(x, y, w, d) {
    return ellipse(x, y, w, d, DEEP, .22)
      + ellipse(x, y - .5, w * .83, d * .7, DEEP, .42)
      + ellipse(x, y - 1, w * .61, d * .38, INK, .7);
  }

  // 共用的等距器件：左右暗面、实底顶面、主题色面及连续棱线。
  function slab(x, y, w, d, h, tone = .56) {
    const left = [x - w / 2, y];
    const back = [x, y - d / 2];
    const right = [x + w / 2, y];
    const front = [x, y + d / 2];
    return polygon([left, front, [x, front[1] + h], [left[0], y + h]], GREEN)
      + polygon([front, right, [right[0], y + h], [x, front[1] + h]], INK)
      + polygon([left, back, right, front], DARK)
      + polygon([left, back, right, front], MAIN, tone)
      + line(`M${xy(...left)} ${[back, right, front, left].map(p => `L${xy(...p)}`).join(" ")} M${xy(...front)}v${h}`, MAIN, .9, .65);
  }

  function cell(x, y, w = 10, d = 5, color = MAIN) {
    return diamond(x, y, w, d, DEEP)
      + diamond(x, y - .5, w - 3, d - 2, color, .8);
  }

  function contacts(x, y, w, d, h) {
    return line([-.31, -.19, .19, .31].map(t => {
      const top = y + d / 2 * (1 - Math.abs(t) * 2) + h * .38;
      return `M${xy(x + w * t, top)}v${n(h * .33)}`;
    }).join(" "), MAIN, 1.1, .46);
  }

  function wire(d, color = MAIN, opacity = .7) {
    return line(d, DEEP, 5, .9) + line(d, color, 1.65, opacity);
  }

  // 箭头直接使用实体三角形，不创建 marker 或 defs。
  function tip(x, y, dx, dy, color = MAIN) {
    const length = Math.hypot(dx, dy);
    const ux = dx / length;
    const uy = dy / length;
    return polygon([[x, y], [x - 6 * ux + 3 * uy, y - 6 * uy - 3 * ux], [x - 6 * ux - 3 * uy, y - 6 * uy + 3 * ux]], color);
  }

  function arrow(d, x, y, dx, dy, color = MAIN) {
    return wire(d, color, .9) + tip(x, y, dx, dy, color);
  }

  function array() {
    let out = ground(158, 91, 135, 4.5);
    // 连续承托轨与六个独立插槽共用一条倾斜母线。
    out += polygon([[26, 64], [271, 46], [294, 59], [49, 78]], GREEN);
    out += polygon([[26, 64], [49, 78], [49, 85], [26, 71]], INK);
    out += polygon([[49, 78], [294, 59], [294, 66], [49, 85]], INK);
    out += polygon([[26, 64], [271, 46], [294, 59], [49, 78]], MAIN, .12);
    out += line("M26,64 49,78 294,59 M49,78v7 M57,81 285,63", MAIN, 1, .45);
    out += line("M37,88 280,70 M42,91 112,86 M237,79 280,76", MAIN, .8, .25);
    for (let i = 0; i < 6; i++) {
      const x = 53 + i * 42;
      const y = 56 - i * 3;
      out += diamond(x, y + 15, 39, 21, DEEP, .9);
    }
    for (let i = 0; i < 6; i++) {
      const x = 53 + i * 42;
      const y = 56 - i * 3 - (i === 3 ? 11 : 0);
      if (i === 3) out += line(`M${x - 11},${y + 21}v7 M${x + 11},${y + 21}v5`, MAIN, 1.3, .6);
      out += slab(x, y, 34, 18, 11, i === 3 ? .88 : .48);
      out += cell(x - 6, y, 8, 5, i === 3 ? LIME : MAIN);
      out += cell(x + 6, y, 8, 5);
      out += contacts(x, y, 34, 18, 11);
    }
    out += arrow("M137,23h24q9,0 9,9v3", 170, 35, 0, 1);
    out += line("M38,67 44,71 M281,57 287,60", MAIN, 1.3, .8);
    out += circle(65, 81, 1.4, LIME);
    out += circle(72, 80.5, 1.1, MAIN, .5);
    out += circle(79, 80, 1.1, MAIN, .3);
    return out;
  }

  function linkedlist() {
    let out = ground(160, 91, 133, 4);
    out += line("M39,83 73,91 109,83 M132,83 166,91 202,83 M225,83 259,91 291,83", MAIN, .8, .16);
    // 两段弯曲指针分别从节点的独立指针格引出。
    out += arrow("M82,53h17q8,0 8,-8v-9q0,-11 11,-11h2q12,0 12,12v6l6,5", 138, 48, 6, 5);
    out += arrow("M175,53h16q8,0 8,8v10q0,11 11,11h2q12,0 12,-12v-8l7,-5", 231, 57, 7, -5);
    const centers = [65, 158, 251];
    for (let i = 0; i < centers.length; i++) {
      const x = centers[i];
      out += ellipse(x + 2, 79, 29, 4.5, DEEP, .65);
      out += slab(x, 53, 58, 28, 13, i === 1 ? .7 : .5);
      out += line(`M${xy(x + 4, 41)}l-15,20`, DEEP, 1.5, .85);
      out += cell(x - 13, 52, 12, 7);
      out += cell(x - 2, 49, 9, 5);
      out += diamond(x + 15, 54, 15, 9, DEEP);
      out += circle(x + 15, 53.5, 2.6, i === 2 ? GOLD : LIME, .9);
      out += line(`M${xy(x + 14, 63)}l9,-4`, MAIN, 1, .6);
      out += contacts(x, 53, 58, 28, 13);
    }
    out += line("M280,53h10v10h-8 M285,57v3", MAIN, 1.4, .6);
    out += circle(107, 38, 1.8, LIME);
    out += circle(199, 67, 1.8, GOLD);
    out += line("M40,39 48,35 M139,33 147,30 M232,37 240,33", MAIN, 1, .32);
    return out;
  }

  function stack() {
    let out = ground(157, 92, 105, 3.5);
    out += polygon([[83, 78], [146, 59], [221, 78], [157, 95]], INK, .75);
    out += line("M83,78 157,95 221,78", MAIN, .85, .24);
    for (let i = 0; i < 3; i++) {
      const y = 68 - i * 11;
      out += slab(148, y, 108, 26, 9, .34 + i * .1);
      out += cell(127, y, 16, 7);
      out += cell(148, y, 16, 7);
      out += cell(169, y, 16, 7);
      out += contacts(148, y, 108, 26, 9);
      out += line(`M${xy(183, y + 12)}l7,-2`, MAIN, 1.4, .52);
    }
    // 栈顶稍向右移并悬起，保持缩小时的层次轮廓。
    out += line("M116,43v9 M208,43v9", MAIN, 1, .4);
    out += slab(164, 32, 108, 26, 9, .85);
    for (const [x, y, color] of [[143, 32, MAIN], [164, 32, LIME], [185, 32, MAIN]]) {
      out += cell(x, y, 16, 7, color);
    }
    out += contacts(164, 32, 108, 26, 9);
    out += line("M123,32 164,22 205,32", LIME, 1, .75);
    out += arrow("M272,31h-23q-9,0 -14,5l-15,9", 220, 45, -15, 9);
    out += arrow("M109,34H85q-15,0 -15,-12v-2", 70, 20, 0, -1);
    out += circle(249, 31, 2.2, GOLD);
    out += line("M62,52v23l16,5 M245,58v18l-15,7", MAIN, 1.1, .35);
    out += diamond(62, 52, 7, 4, MAIN, .55);
    out += diamond(245, 58, 7, 4, MAIN, .55);
    return out;
  }

  // 椭圆环的弧段直接计算端点，每段均有真实厚度及独立存储格。
  function ringPoint(x, y, rx, ry, angle) {
    return [x + Math.cos(angle) * rx, y + Math.sin(angle) * ry];
  }

  function ringTop(start, end) {
    const a = ringPoint(160, 53, 81, 27, start);
    const b = ringPoint(160, 53, 81, 27, end);
    const c = ringPoint(160, 53, 48, 16, end);
    const d = ringPoint(160, 53, 48, 16, start);
    return `M${xy(...a)}A81,27 0 0 1 ${xy(...b)}L${xy(...c)}A48,16 0 0 0 ${xy(...d)}Z`;
  }

  function ringWall(start, end, inner) {
    const rx = inner ? 48 : 81;
    const ry = inner ? 16 : 27;
    const a = ringPoint(160, 53, rx, ry, start);
    const b = ringPoint(160, 53, rx, ry, end);
    return `M${xy(...a)}A${rx},${ry} 0 0 1 ${xy(...b)}v12A${rx},${ry} 0 0 0 ${xy(a[0], a[1] + 12)}Z`;
  }

  function queue() {
    let out = ground(160, 92, 101, 3.5);
    const segments = Array.from({ length: 8 }, (_, i) => {
      const start = -Math.PI + i * Math.PI / 4 + .04;
      return { start, end: start + Math.PI / 4 - .08, middle: start + (Math.PI / 4 - .08) / 2 };
    });
    for (const s of segments) {
      out += shape(ringWall(s.start, s.end, Math.sin(s.middle) < 0), Math.sin(s.middle) < 0 ? INK : GREEN);
    }
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const top = ringTop(s.start, s.end);
      out += shape(top, DARK);
      out += shape(top, MAIN, i === 1 || i === 5 ? .85 : i < 5 ? .5 : .2);
      out += line(top, MAIN, .85, .55);
      const [x, y] = ringPoint(160, 53, 64, 21.5, s.middle);
      out += diamond(x, y, 9, 4.5, DEEP);
      out += diamond(x, y - .4, 5, 2.2, i === 1 ? GOLD : i === 5 ? LIME : MAIN, .85);
    }
    out += arrow("M122,53q9,-12 25,-12h19", 166, 41, 1, 0, LIME);
    out += arrow("M198,56q-9,12 -25,12h-19", 154, 68, -1, 0);
    out += arrow("M31,37h18q9,0 15,5l17,10", 81, 52, 17, 10);
    out += arrow("M239,62h25q16,0 16,-15V36", 280, 36, 0, -1);
    out += slab(40, 70, 26, 13, 7, .5);
    out += cell(40, 70, 12, 6, LIME);
    out += slab(279, 76, 26, 13, 7, .24);
    out += cell(279, 76, 12, 6);
    out += line("M104,83v5 M118,87v4 M202,87v4 M216,83v5", MAIN, 1.2, .45);
    return out;
  }

  function tree() {
    let out = ground(160, 93, 126, 2.5);
    // 主干对称展开，左密右疏，避免与完整二叉堆的轮廓混同。
    const edges = [
      "M160,38v3q0,4 -8,6L106,52",
      "M160,38v3q0,4 8,6l46,5",
      "M106,62v3q0,4 -7,6L68,78",
      "M106,62v3q0,4 7,6l23,7",
      "M214,62v3q0,4 7,6l31,7"
    ];
    for (const d of edges) out += wire(d);
    out += circle(160, 42, 2.2, LIME);
    out += circle(106, 66, 1.8, MAIN, .8);
    out += circle(214, 66, 1.8, MAIN, .8);
    const nodes = [[160, 27, 40, .85], [106, 51, 42, .62], [214, 51, 42, .62], [68, 78, 38, .45], [136, 78, 38, .45], [252, 78, 38, .45]];
    for (let i = 0; i < nodes.length; i++) {
      const [x, y, w, tone] = nodes[i];
      out += slab(x, y, w, 17, 7, tone);
      out += cell(x - 6, y, 8, 5, i === 0 ? LIME : MAIN);
      out += cell(x + 6, y, 8, 5);
      out += contacts(x, y, w, 17, 7);
    }
    out += line("M45,89 68,95 91,89 M113,89 136,95 159,89 M229,89 252,95 275,89", MAIN, .8, .2);
    out += line("M31,74h11v9 M279,74h10v9", MAIN, 1, .26);
    out += diamond(31, 74, 7, 4, MAIN, .4);
    out += diamond(289, 83, 7, 4, MAIN, .4);
    return out;
  }

  function graph() {
    let out = ground(161, 93, 135, 2.5);
    const routes = [
      "M61,53 111,27", "M111,27h102", "M213,27 266,55",
      "M266,55 215,78", "M215,78H114", "M114,78 61,53",
      "M61,53h45q10,0 19,-5l44,-21h44",
      "M111,27 150,46q5,3 8,8l10,12 47,12",
      "M114,78 168,54q8,-4 17,-4h51l30,5"
    ];
    for (const d of routes) out += wire(d, MAIN, .55);
    // 中央跨线的短桥明确区分路线交叉与实体站点。
    out += line("M146,46q6,-8 13,4", DEEP, 6, 1);
    out += line("M146,46q6,-8 13,4", MAIN, 1.65, .85);
    out += line("M126,27h29 M230,71l14,-6", LIME, 1.8, .85);
    const nodes = [[61, 53], [111, 27], [213, 27], [266, 55], [215, 78], [114, 78]];
    for (let i = 0; i < nodes.length; i++) {
      const [x, y] = nodes[i];
      out += slab(x, y, 34, 17, 7, i === 2 ? .82 : .5);
      out += diamond(x, y, 18, 9, DEEP);
      out += ellipse(x, y - .5, 4.6, 2.4, MAIN, .85);
      out += circle(x, y - .6, 1.3, i === 2 ? GOLD : LIME, .9);
      out += contacts(x, y, 34, 17, 7);
    }
    out += circle(182, 27, 1.7, MAIN, .85);
    out += circle(240, 41, 1.7, MAIN, .85);
    out += circle(87, 66, 1.7, LIME, .9);
    out += line("M34,64v13l13,6 M276,78l12,-6v-8", MAIN, .85, .25);
    return out;
  }

  function hash() {
    let out = ground(164, 93, 136, 2.5);
    out += wire("M65,49h19q7,0 12,5l9,7");
    // 探测线跨越桶沿；前两桶已占用，第三桶为本次落点。
    for (let i = 0; i < 3; i++) {
      const x = 116 + i * 51;
      out += arrow(`M${x},47v-9q0,-12 12,-12h15q12,0 12,12v9`, x + 39, 47, 0, 1, i < 2 ? GOLD : MAIN);
      out += line(`M${x + 39},47l12,6`, i < 2 ? GOLD : MAIN, 1.4, .7);
    }
    out += slab(49, 49, 39, 24, 12, .72);
    out += line("M43,43l-3,9 M51,41l-3,9 M39,46l15,-3 M37,50l15,-3", DEEP, 1.8, 1);
    out += contacts(49, 49, 39, 24, 12);
    out += cell(49, 59, 10, 4, LIME);
    for (let i = 0; i < 4; i++) {
      const x = 116 + i * 51;
      out += slab(x, 64, 39, 26, 14, i === 2 ? .62 : .3);
      out += diamond(x, 64, 28, 18, DEEP);
      out += polygon([[x - 14, 64], [x, 55], [x + 14, 64], [x + 10, 67], [x, 61], [x - 10, 67]], INK);
      if (i < 3) {
        out += slab(x, 59, 22, 12, 5, i === 2 ? .86 : .48);
        out += cell(x, 59, 11, 6, i === 2 ? LIME : MAIN);
      } else {
        out += line(`M${x - 8},66l8,4 8,-4`, MAIN, .8, .4);
      }
      out += contacts(x, 64, 39, 26, 14);
      out += circle(x + 7, 82, 1.6, i < 2 ? GOLD : i === 2 ? LIME : MAIN, i === 3 ? .3 : .9);
    }
    out += line("M97,90h32 M148,90h32 M199,90h32 M250,90h32", MAIN, .8, .25);
    out += arrow("M28,77h17q9,0 9,-8v-2", 54, 67, 0, -1);
    return out;
  }

  function heap() {
    let out = ground(160, 93, 131, 2.5);
    const edges = [
      "M160,37v6l-54,9", "M160,37v6l54,9",
      "M106,62v6L64,78", "M106,62v6l22,10",
      "M214,62v6l-22,10", "M214,62v6l42,10"
    ];
    for (const d of edges) out += wire(d, MAIN, .75);
    out += line("M160,37v6l-54,9", LIME, 1.4, .85);
    // 完整的七节点三层结构，节点尺寸向下递增，根节点保留优先级高光。
    const nodes = [[160, 27, 30, 14, .9], [106, 51, 36, 16, .63], [214, 51, 36, 16, .63], [64, 78, 44, 18, .44], [128, 78, 44, 18, .44], [192, 78, 44, 18, .44], [256, 78, 44, 18, .44]];
    for (let i = 0; i < nodes.length; i++) {
      const [x, y, w, d, tone] = nodes[i];
      out += slab(x, y, w, d, 7, tone);
      out += cell(x - 5, y, 8, 4.5, i === 0 ? GOLD : MAIN);
      out += cell(x + 5, y, 8, 4.5, i === 0 ? LIME : MAIN);
      out += contacts(x, y, w, d, 7);
      out += line(`M${xy(x + w * .16, y + d / 2 + 3)}l${n(w * .18)},${n(-d * .18)}`, MAIN, 1.1, .5);
    }
    out += diamond(160, 19, 7, 4, GOLD, .95);
    out += circle(133, 47.5, 1.4, LIME);
    out += circle(187, 47.5, 1.4, MAIN, .8);
    out += line("M38,86v6h244v-6", MAIN, .8, .26);
    out += line("M98,93v2 M160,93v2 M222,93v2", MAIN, 1.2, .45);
    return out;
  }

  function svg(content) {
    return `<svg xmlns="http://www.w3.org/2000/svg" class="district-art" viewBox="0 0 320 112" width="320" height="112" aria-hidden="true" focusable="false" pointer-events="none" preserveAspectRatio="xMidYMid meet" fill="none" stroke-linecap="round" stroke-linejoin="round" style="display:block;width:100%;height:100%;pointer-events:none;user-select:none">${content}</svg>`;
  }

  // 预生成的静态字符串可在多张卡片中重复插入，没有可变渲染状态。
  const drawings = Object.freeze({
    array: svg(array()), linkedlist: svg(linkedlist()), stack: svg(stack()), queue: svg(queue()),
    tree: svg(tree()), graph: svg(graph()), hash: svg(hash()), heap: svg(heap())
  });
  const allIds = Object.freeze(Object.keys(drawings));
  const district = (id) => typeof id === "string" && Object.hasOwn(drawings, id) ? drawings[id] : "";
  return Object.freeze({ district, allIds });
})();
