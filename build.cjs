const fs=require('node:fs');
process.chdir(__dirname);
const code=['core','view','app'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n');
fs.writeFileSync('WAYPOINT.html',fs.readFileSync('index.template','utf8').replace('/*SOURCE*/',()=>code))
