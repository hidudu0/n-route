#!/bin/zsh
# 반복 개선 루프. 실행: zsh scripts/loop.sh [최대 회차=20] [최대 시간=3]
# 회차마다 새 claude -p가 한 가지를 고친다. 채점은 이 스크립트가 한다.
# 점수가 오르면 커밋, 아니면 되돌린다. 5회 연속 기각이면 멈춘다.
# 주의: --dangerously-skip-permissions는 확인 없이 파일을 고치고 명령을 실행한다. git으로 되돌릴 수 있는 이 폴더에서만 쓴다.
set -u
cd "${APP:-${0:A:h}/..}"
MAX=${1:-20}; HOURS=${2:-3}
LOOP=docs/loop; mkdir -p $LOOP/logs; touch $LOOP/notes.md
PROTECT=(scripts/score.ts scripts/loop.sh scripts/loop-prompt.md src/core/types.ts)

node scripts/score.ts > $LOOP/last-score.txt 2>&1
best=$(tail -n 1 $LOOP/last-score.txt | sed -E 's/^SCORE ([0-9]+).*/\1/')
[[ -f $LOOP/scores.tsv ]] || printf '회차\t시각\t걸린초\t점수\t최고\t판정\n' > $LOOP/scores.tsv
printf 'base\t%s\t0\t%s\t%s\t기준\n' "$(date +%H:%M)" "$best" "$best" >> $LOOP/scores.tsv
end=$((SECONDS + HOURS * 3600)); stale=0
n0=$(($(wc -l < $LOOP/scores.tsv)))

for i in $(seq 1 $MAX); do
  (( SECONDS > end )) && { echo "시간 다 됨"; break; }
  tag="$((n0 + i))"
  before=$(git rev-parse HEAD); t0=$SECONDS
  claude -p "$(cat scripts/loop-prompt.md)" --dangerously-skip-permissions --model opus > $LOOP/logs/run-$tag.log 2>&1
  git checkout -q $before -- $PROTECT
  node scripts/score.ts > $LOOP/score-$tag.txt 2>&1
  score=$(tail -n 1 $LOOP/score-$tag.txt | sed -E 's/^SCORE ([0-9]+).*/\1/')
  [[ $score == <-> ]] || score=0
  if (( score > best )); then
    git add -A && git commit -qm "loop $tag: score $best -> $score" || true
    verdict=채택; best=$score; stale=0
    cp $LOOP/score-$tag.txt $LOOP/last-score.txt
  else
    git reset -q --hard $before && git clean -fdq
    verdict=기각; stale=$((stale + 1))
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$tag" "$(date +%H:%M)" "$((SECONDS - t0))" "$score" "$best" "$verdict" >> $LOOP/scores.tsv
  (( stale >= 5 )) && { echo "5회 연속 기각, 멈춤"; break; }
  sleep 30
done
echo "끝. 최고 점수 $best"
