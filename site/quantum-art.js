'use strict';
/* The picture behind the quantum check: Schrödinger's cat, where the cat is
   your public key. Drawn by hand in the style of the Wallet DNA pets (dna.js);
   one letter is one tile. Three scenes: the cat in the box, out of it, and a
   cat that never had a box. */
const boxArt = {
 shut: [
 '....CCCCCCCCCCCCCCCCCCCCCCCC....',
 '...CCCCCCCCCCCTTTTCCCCCCCCCCC...',
 '..CCCCCCCCCCCCTTTTCCCCCCCCCCCC..',
 '.EEEEEEEEEEEEEttttEEEEEEEEEEEEE.',
 '.DDDDDDDDDDDDDTTTTDDDDDDDDDDDDD.',
 '.DDDDDDDDDDDDDTTTTDDDDDDDDDDDDD.',
 '.DDDDDDDDDDDDDDDDDDDDDDDDDDDDDD.',
 '.DDDDDDKKKKKKKKKKKKKKKKKKDDDDDD.',
 '.DDDDDKKKKKvvKKKKKKvvKKKKKDDDDD.',
 '.DDDDDKKKKvvvvvvvvvvvvKKKKDDDDD.',
 '.DDDDDKKKvvYYYvvvvYYYvvKKKDDDDD.',
 '.DDDDDKKKvvYKYvvvvYKYvvKKKDDDDD.',
 '.DDDDDKKKvvYYYvvvvYYYvvKKKDDDDD.',
 '.DDDDDKKKKvvvvvvvvvvvvKKKKDDDDD.',
 '.DDDDDDKKKKvvvvvvvLBBLKKKDDDDDD.',
 '.DDDDDDDDDDDDDDDDDBBBBDDDDDDDDD.',
 '.DDDDDDDDDDDDDDDDDBBBBDDDDDDDDD.',
 '.DDDDDDDDDDDDDDDDDWSWSDDDDDDDDD.',
 '.DDDDDDDDDDDDDDDDDDDDDDDDDDDDDE.',
 '.DDDDDDDDDDDDDDDDDDDDDDDDDDDDEE.',
 '.DDDDDDDDDDDDDDDDDDDDDDDDDDDEEE.',
 '.EEEEEEEEEEEEEEEEEEEEEEEEEEEEEE.'],
 open: [
 '..CCCC........................CCCC..',
 '.CCCCCC......................CCCCCC.',
 'CCCCCCCCC..................CCCCCCCCC',
 '.CCCCCCCCCKKKKKKKKKKKKKKKKCCCCCCCCC.',
 '...CCCCCKKKKKKKKKKKKKKKKKKKKCCCCC...',
 '....EEEEEEEEEEEEEEEEEEEEEEEEEEEE....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDDDD....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDDDD....',
 '....DDDDDDKKKKKKKKKKKKKKKKDDDDDD....',
 '....DDDDDKKKKKKKKKKKKKKKKKKDDDDD....',
 '....DDDDDKKKKKKKKKKKKKKKKKKDDDDD....',
 '....DDDDDKKKKKKKKKKKKKKKKKKDDDDD....',
 '....DDDDDKKKKKKKKKKKKKKKKKKDDDDD....',
 '....DDDDDDKKKKKKKKKKKKKKKKDDDDDD....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDDDD....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDDDD....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDDDE....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDDEE....',
 '....DDDDDDDDDDDDDDDDDDDDDDDDDEEE....',
 '....EEEEEEEEEEEEEEEEEEEEEEEEEEEE....']
};
const catArt = [
 '..BB..........BB.......',
 '..BBB........BBB.......',
 '..BPBB......BBPB.......',
 '..BPPBBBBBBBBPPB.......',
 '..LLBBBSBBSBBBBB.......',
 '.LLBBBBSBBSBBBBBB......',
 '.LBBBBBBBBBBBBBBB....LL',
 '.BBKKKBBBBBBKKKBB...LBB',
 '.BBKWKBBBBBBKWKBB...BBS',
 '.BBKKKBBNNBBKKKBB...BS.',
 '.BPPBBWWWWWWBBPPB..LBS.',
 '..BBBBWWKKWWBBBB...BB..',
 '...BBBBWWWWBBBB...LBS..',
 '....AAAAAAAAAA....BBS..',
 '....BBBWWWWBBB...LBS...',
 '...BBBWWWWWWBBB..BBS...',
 '...BBBWWWWWWBBBBBBBS...',
 '..LBBBWWWWWWBBBBBBS....',
 '..LBBBBWWWWBBBBBSSS....',
 '..LBBBBBWWBBBBBBSS.....',
 '..BBBBBBBBBBBBBBSS.....',
 '..WWWSBBBBBBSWWWS......'];
// what the cat ran off with
const keyArt = ['.GGG........','GGgGG.......','GgggGGGGGGGG','GGgGGHHGHGHH','.GGG...G.G..'];
// the same cat in sunglasses: it never needed a box
const shadesArt = {6:'.KKKKKKKKKKKKKKKK',7:'.BKKKKKKBKKKKKKBB',8:'.BKKKWKKBKKKWKKBB',9:'.BBKKKKBNBKKKKBBB'};
const catInk = {B:'#ad8bfa',L:'#e2d1ff',S:'#7356d6',K:'#211930',W:'#fff8eb',P:'#ff8fa6',N:'#ff8fa6',A:'#43d9c1',G:'#ffd45c',H:'#d99a2b',g:'#211930',
 C:'#f0c489',D:'#dda463',E:'#b87c42',T:'#fff1d2',t:'#e6cda0',v:'#3b2c5c',Y:'#e9ff7a'};
function drawArt(g,art,x,y,s,ink=catInk){
 const px=(a,b,w,h,c)=>{g.fillStyle=c;g.fillRect(Math.round(x+a*s),Math.round(y+b*s),Math.ceil(w*s),Math.ceil(h*s))};
 const on=(i,j)=>art[j]&&art[j][i]&&art[j][i]!=='.';
 // a thin dark line around the figure, so that it reads on any background
 art.forEach((row,j)=>[...row].forEach((ch,i)=>{if(ch!=='.'){px(i-.4,j,1.8,1,ink.K);px(i,j-.4,1,1.8,ink.K)}}));
 art.forEach((row,j)=>[...row].forEach((ch,i)=>{if(on(i,j))px(i,j,1,1,ink[ch])}));
}
/* scene: 'hidden' | 'open' | 'always'; the art stands on a floor line at y */
function drawScene(g,scene,cx,floor,s,tone){
 const shade=(x,w)=>{g.fillStyle='#0004';g.beginPath();g.ellipse(x,floor,w*s/2,s*1.3,0,0,7);g.fill()};
 const spark=(x,y,k,c=tone)=>{g.fillStyle=c;g.fillRect(x-2*k,y,5*k,k);g.fillRect(x,y-2*k,k,5*k)};
 if(scene==='hidden'){
  shade(cx,36);drawArt(g,boxArt.shut,cx-16*s,floor-22*s,s);
  spark(cx-22*s,floor-19*s,s*.55);spark(cx+21*s,floor-23*s,s*.75);spark(cx+23*s,floor-7*s,s*.4);
 }else if(scene==='open'){
  shade(cx-8*s,34);shade(cx+13*s,22);drawArt(g,boxArt.open,cx-26*s,floor-21*s,s);drawArt(g,catArt,cx+4*s,floor-21*s,s);drawArt(g,keyArt,cx+7*s,floor-9.4*s,s*.8);
  spark(cx-25*s,floor-25*s,s*.6);spark(cx+27*s,floor-23*s,s*.75);
 }else{
  shade(cx+s,24);const cool=catArt.map((r,j)=>shadesArt[j]?shadesArt[j]+r.slice(17):r);
  drawArt(g,cool,cx-10*s,floor-21.5*s,s);drawArt(g,keyArt,cx-7*s,floor-9.9*s,s*.8);
  spark(cx-18*s,floor-17*s,s*.75);spark(cx+18*s,floor-21*s,s*.55);spark(cx-16*s,floor-5*s,s*.4);
 }
}
if(typeof module!=='undefined')module.exports={boxArt,catArt,shadesArt,keyArt,catInk,drawArt,drawScene};
