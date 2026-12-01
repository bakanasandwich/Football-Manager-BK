#!/bin/bash
# 사용법: bash tools/styles_par.sh 8   (병렬로 스타일 상성 리그 실행)
N=${1:-8}; P=${2:-6}; D=$(mktemp -d)
for i in $(seq 0 $((P-1))); do SHARD=$i SHARDS=$P JSON=1 node tools/styles.mjs $N > $D/$i.json & done; wait
node -e "
const fs=require('fs');const d='$D';const all={};
for(const f of fs.readdirSync(d)){const r=JSON.parse(fs.readFileSync(d+'/'+f));for(const k in r){const a=all[k]||(all[k]={pts:0,gf:0,ga:0,n:0,adv:[0,0,0],dis:[0,0,0]});const b=r[k];a.pts+=b.pts;a.gf+=b.gf;a.ga+=b.ga;a.n+=b.n;for(let i=0;i<3;i++){a.adv[i]+=b.adv[i];a.dis[i]+=b.dis[i];}}}
let F=[0,0,0];for(const k in all){const r=all[k];F=F.map((x,i)=>x+r.adv[i]);console.log(k.padEnd(11),'ppg',(r.pts/r.n).toFixed(2),'gf',(r.gf/r.n).toFixed(2),'ga',(r.ga/r.n).toFixed(2),' 유리 W-D-L',r.adv.join('-'),' 불리',r.dis.join('-'));}
console.log('유리한 쪽 W-D-L',F.join('-'));"
