'use strict';
// A visual seed only. Never use for identity or proof of ownership.
const petSteps=[0,10,50,200,500,1000];
function walletPet(address,[eth,bnb],actions=0){
 if(!Number.isSafeInteger(actions)||actions<0)throw Error('Invalid action count');
 if(!/^0x[\da-f]{40}$/i.test(address)||eth<0n||bnb<0n)throw Error('Invalid wallet');
 let seed=2166136261;
 for(const ch of address.toLowerCase())seed=Math.imul(seed^ch.charCodeAt(0),16777619)>>>0;
 const level=petSteps.filter(n=>actions>=n).length;
 const name=['Miso','Kiko','Pip','Mochi','Zuzu','Taro','Pixel','Nova','Lumi','Echo','Mika','Ollie','Bean','Nori','Pico','Boba'][seed%16];
 const original=Object.keys(petArt)[(seed>>>16)%8];
 const type=level===6?'Whale':original==='Whale'?['Fox','Jelly','Cactus','Bat','Snail','Bunny','Duck'][(seed>>>10)%7]:original;
 const title=['Hatchling','Scout','Runner','Pilot','Guardian','Legend'][level-1];
 const affinity=eth===bnb?'Dual':eth>bnb?'Ethereum':'BNB Chain';
 return {seed,level,name,type,title,affinity,actions,next:petSteps[level]??null};
}
// Each silhouette has its own pose. One tile is two logical pixels.
const petArt = {
 Fox: [
 '..B......B......',
 '..BB....BB......',
 '..BPBBBBPB......',
 '..BBBBBBBB....WW',
 '.BLBBBBBBBB..WWW',
 '.BBKBBBBKBB..WWB',
 '.WPWWKKWWPW.BBBB',
 '..WWWWWWWW..BLBB',
 '....SWWBB...BBSB',
 '....BAAABBB.BBSS',
 '....BWWBBBBBSSS.',
 '....BWWBBSSBSS..',
 '....SWBSBSSSS...',
 '....SS.SS.SSS...'],
 Jelly: [
 '.....LLLLLL.....',
 '...LLBBBBBBLL...',
 '..LLWWBBBBBBBL..',
 '..BWWBBBBBBBBB..',
 '.BLBBBBBBBBBBBB.',
 '.BBBBBBBBBBBBBB.',
 '.BBKKBBBBBBKKBB.',
 '.BBKKBBBBBBKKBB.',
 '.BPPBBBKKBBBPPB.',
 '.SSBBBBBBBBBBSS.',
 '..SSSAAASSAASS..',
 '...B..BB..B..B..',
 '..BB..B...BB.BB.',
 '..L...BB...B..L.',
 '.......L..LL....'],
 Whale: [
 '.....L..L.......',
 '......LL........',
 '.......L.....BBB',
 '....LLLLL...BBBS',
 '..LLBBBBBB..BSS.',
 '.BLWBBBBBBB.BSBB',
 '.BWBBBBBBBBBBSBS',
 'BBBBBBBBBBBBBSS.',
 'BBKKBBBBBBBBSS..',
 'BBKKBBBBSSBSS...',
 'WPPBBBBSABSS....',
 'WWWWWWBSBSW.....',
 '.WWWWWWSSW......',
 '...WWWWW........'],
 Cactus: [
 '.......P.P......',
 '......PPWPP.....',
 '.......PPP......',
 '......LLBBB.....',
 '.....BLBBBBS....',
 '..BL.BLBBBBS....',
 '.BLB.BKBBKBS.BB.',
 '.BLB.BKBBKBS.BS.',
 '.BBB.BPBBPBS.BS.',
 '..BBBBBKKBBBSSS.',
 '...SSBLBBBBSSS..',
 '.....SLBBBBS....',
 '....AAAAAAAAA...',
 '.....WWWWWWW....',
 '.....WAAAASS....',
 '......SSSSS.....'],
 Bat: [
 '....B......B....',
 '....BB....BB....',
 '....BPBBBBPB....',
 '.LL.BBBBBBBB.LL.',
 'LBLBBSSBBSSBBLBL',
 'BBSBWWKBBKWWBSBB',
 'BSBBWWKBBKWWBBSB',
 'SSBBBPBBBBPBBBSS',
 'SBSBSBWWWWBSBSBS',
 'SB.SBSBWWBSBS.BS',
 'S...SSBAABSS...S',
 '.....SBBBBS.....',
 '......SBBS......',
 '......W..W......'],
 Snail: [
 '.WWW..WWW.......',
 '.WKW..WKW.......',
 '.WWW..WWW.......',
 '..B....B..LLLL..',
 '..B....B.LBBBBL.',
 '.WWWWWWWBBSSBBB.',
 '.WPWWWPLBSSLLBBB',
 '.WWKKWWLBSLBSBBB',
 '.WWWWWWLBSBSSBBS',
 '..WAAAWLBSBBBBS.',
 '..WWWWW.LSSSSS..',
 '..WWWWWWWWWWWW..',
 '.WLLLLLLLLLLLLL.',
 '.SSSSSSSSSSSSSSS'],
 Bunny: [
 '...LL....LLL....',
 '..LWWL..LWWWL...',
 '..WPPL..WPPWL...',
 '..WPPL..WPPWL...',
 '..WPPL..WPPW....',
 '..WWWWWWWWW.....',
 '.LWWWWWWWWWW....',
 '.WWKWWWWKWWW....',
 '.WWKWWWWKWWW....',
 '.WPPWKKWPPWW....',
 '..LWWWWWWWWL.LL.',
 '...BAAAAABB.LWWL',
 '...BWWBWWBBBLWWL',
 '...BBBBBBBBBSLL.',
 '..WWWSBBWWWS....'],
 Duck: [
 '.....LL.L.......',
 '....LBBBBB......',
 '...LWBBBBBB.....',
 '...BBBBBKBB.....',
 '...BBBBBKBAAAA..',
 '...BBBPBBBAAA...',
 '....SBBBBB......',
 'BB..SAAAAB......',
 'BLBBBBBBBBB.....',
 '.BBBBSSBBBBB....',
 '.SBLWWWBBBBB....',
 '..SWWWWBBBS.....',
 '...SSSSSSS......',
 '....AA..AA......',
 '....AAA.AAA.....']
};
const petPalette = {
 Fox:['#ff894e','#ffd68c','#c74639'], Jelly:['#b291ff','#edd5ff','#7353df'],
 Whale:['#4dbbf8','#9af4ff','#3864bc'], Cactus:['#62d99b','#bbf888','#23896c'],
 Bat:['#ad8bfa','#ffb3eb','#6852c8'], Snail:['#ff8486','#ffca81','#bd4561'],
 Bunny:['#f888bc','#ffc8e2','#c96794'], Duck:['#ffd44d','#fff49a','#ed992d']
};
// Less common coats keep two wallets of the same species distinguishable.
function petCoat({seed,type}){
 const variants=[
  ['#8a97ff','#d2dbff','#5052b7'],['#43d9c1','#b4fff1','#1d847e'],
  ['#f68fb6','#ffdbdd','#ba427b'],['#eca65d','#ffe8a9','#aa573c']
 ];
 return (seed>>>22)%3===2 ? variants[(seed>>>8)%4] : petPalette[type];
}
function drawPet(g,pet,x,y,scale){
 const {seed,level,type,affinity}=pet;
 const art=petArt[type];
 const [base,light,shade]=petCoat(pet);
 const accent=affinity==='Dual'?'#75ebcf':affinity==='Ethereum'?'#abadff':'#ffad34';
 const colors={B:base,L:light,S:shade,K:'#211930',W:'#fff8eb',P:'#ff8fa6',A:level>=2?accent:shade};
 const flip=!!(seed&256);
 const top=Math.floor((16-art.length)/2);
 g.save();g.translate(x,y);g.scale(scale,scale);
 function pixel(a,b,c,w=1,h=1){g.fillStyle=c;g.fillRect(a-16,b-16,w,h)}
 function tile(i,j,color){pixel((flip?15-i:i)*2,(j+top)*2,color,2,2)}
 // A narrow outline keeps the light sprites legible on a white background.
 art.forEach((line,j)=>[...line].forEach((ch,i)=>{
  if(ch==='.')return;
  const a=(flip?15-i:i)*2,b=(j+top)*2;
  pixel(Math.max(0,a-1),b,colors.K,a===0||a===30?3:4,2);
  pixel(a,Math.max(0,b-1),colors.K,2,b===0||b===30?3:4);
 }));
 art.forEach((line,j)=>[...line].forEach((ch,i)=>{
  if(ch==='.')return;
  tile(i,j,colors[ch]);
  const a=(flip?15-i:i)*2,b=(j+top)*2;
  if(ch==='K' && line[i-1]!=='K' && line[i+1]!=='K' && art[j+1]?.[i]==='K')pixel(a,b,'white');
  if(ch==='B' && (seed&512) && (i+3*j)%11===0)pixel(a,b,light);
 }));
 // Level ornaments sit outside the face, even on the two tall species.
 function spark(a,b,c){pixel(a-2,b,c,5);pixel(a,b-2,c,1,5);pixel(a,b,'#fff')}
 if(level>=3)spark(flip?2:29,3,accent);
 if(level>=4)spark(flip?29:2,28,light);
 if(level>=5)spark(flip?29:2,3,'#ffdc70');
 if(level===6){
  pixel(11,3,'#d57a27',10,2);pixel(11,1,'#ffe477',2,3);
  pixel(15,0,'#fff197',2,4);pixel(19,1,'#ffe477',2,3);pixel(12,2,'#ffcf50',8,2);
 }
 g.restore();
}
function paintDNA(g,p,demo,avatar=false){
 const text=(str,x,y,size,color='#faf8ff',align='center')=>{
  g.fillStyle=color;g.textAlign=align;g.font='bold '+size+'px Arial,sans-serif';g.fillText(str,x,y,944);
 };
 const tone=petCoat(p)[1];
 const cy=avatar?540:505;
 const grad=g.createRadialGradient(540,cy,30,540,cy,620);
 grad.addColorStop(0,tone+'55');grad.addColorStop(1,'#1d192d');
 g.fillStyle='#1d192d';g.fillRect(0,0,1080,1350);
 g.fillStyle=grad;g.fillRect(0,0,1080,1350);
 if(avatar){drawPet(g,p,540,540,30);return}
 text('N(•)N Wallet',65,99,44,'#fff','left');text(demo?'WALLET DNA   /   DEMO':'WALLET DNA',1015,99,33,tone,'right');
 g.fillStyle=tone;
 for(const [x,y,s] of [[203,340,9],[820,235,7],[876,610,11],[154,672,6]]){
  g.fillRect(x-2*s,y,5*s,s);g.fillRect(x,y-2*s,s,5*s);
 }
 drawPet(g,p,540,cy,20);
 text(p.name+' the '+p.type,540,933,99);
 text('Starting form',540,1025,54,tone);
 text(p.affinity+' affinity',540,1102,40,'#d1cada');
 g.fillStyle='#534c65';g.fillRect(65,1195,950,2);
 text('tavarov.com/games',65,1285,36,'#fff','left');text('WALLET DNA ↗',1015,1285,33,tone,'right');
}
