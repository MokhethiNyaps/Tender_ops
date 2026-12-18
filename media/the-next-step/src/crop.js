const { createCanvas, loadImage } = require('@napi-rs/canvas');
const fs=require('fs');
(async()=>{
  const img = await loadImage(process.argv[2]);
  const [x,y,w,h,scale]=process.argv.slice(3).map(Number);
  const c=createCanvas(Math.round(w*scale),Math.round(h*scale));
  const ctx=c.getContext('2d');
  ctx.imageSmoothingEnabled=true;
  ctx.drawImage(img,x,y,w,h,0,0,w*scale,h*scale);
  fs.writeFileSync(process.argv[8], c.toBuffer('image/png'));
})();
