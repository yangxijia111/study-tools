export function styleTokenForId(id:string):number {
  let hash=0;for(const char of id)hash=(Math.imul(hash,31)+char.charCodeAt(0))>>>0;return hash%6;
}

