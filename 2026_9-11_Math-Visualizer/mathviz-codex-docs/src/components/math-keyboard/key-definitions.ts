export type KeyboardGroup="基础"|"代数"|"函数"|"微积分"|"常数";
export interface MathKeyDefinition {id:string;label:string;ariaLabel:string;latex:string;group:KeyboardGroup}
const groups:Record<KeyboardGroup,[string,string][]> = {
 "基础":[...Array.from({length:10},(_,n)=>[String(n),String(n)] as [string,string]),["x","x"],["a","a"],[".","."],["+","+"],["−","-"],["×",String.raw`\times`],["÷",String.raw`\div`],["=","="],["(","("],[")",")"],[",",","]],
 "代数":[["分数",String.raw`\frac{#@}{#?}`],["平方",String.raw`\left(#@\right)^2`],["幂",String.raw`\left(#@\right)^{#?}`],["平方根",String.raw`\sqrt{#@}`],["n 次根",String.raw`\sqrt[#?]{#@}`],["绝对值",String.raw`\left|#@\right|`],["倒数",String.raw`\frac{1}{#@}`],["阶乘",String.raw`#@!`]],
 "函数":[["sin",String.raw`\sin(#?)`],["cos",String.raw`\cos(#?)`],["tan",String.raw`\tan(#?)`],["arcsin",String.raw`\arcsin(#?)`],["arccos",String.raw`\arccos(#?)`],["arctan",String.raw`\arctan(#?)`],["ln",String.raw`\ln(#?)`],["log",String.raw`\log(#?)`],["exp",String.raw`e^{#?}`]],
 "微积分":[["极限",String.raw`\lim_{x\to #?}#?`],["导数",String.raw`\frac{d}{dx}#?`],["积分",String.raw`\int #?\,dx`],["定积分",String.raw`\int_{#?}^{#?}#?\,dx`],["求和",String.raw`\sum_{n=#?}^{#?}#?`],["连乘",String.raw`\prod_{n=#?}^{#?}#?`],["无穷",String.raw`\infty`],["偏导",String.raw`\partial`]],
 "常数":[["π",String.raw`\pi`],["e","e"],["α",String.raw`\alpha`],["β",String.raw`\beta`],["γ",String.raw`\gamma`],["Δ",String.raw`\Delta`],["θ",String.raw`\theta`],["λ",String.raw`\lambda`],["μ",String.raw`\mu`],["σ",String.raw`\sigma`],["φ",String.raw`\phi`],["ω",String.raw`\omega`]],
};
export const KEYS:MathKeyDefinition[]=Object.entries(groups).flatMap(([group,keys])=>keys.map(([label,latex],index)=>({id:group+"-"+index,label,latex,ariaLabel:"插入"+label,group:group as KeyboardGroup})));
export const GROUPS=Object.keys(groups) as KeyboardGroup[];


