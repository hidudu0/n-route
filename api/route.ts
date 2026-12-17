// 카카오모빌리티 다중 경유지 길찾기 프록시 (Vercel 함수 → /api/route). REST 키는 서버에만 둔다.
// 근거: docs/research.md 4-6. 키가 없으면 503을 돌려주고, src/kakao가 추정값으로 대신한다.
// ponytail: 본문을 그대로 넘긴다. 남이 직접 불러 쿼터를 쓸 수 있음, 오래 쓸 거면 경유지 수 검사나 토큰을 붙인다
export default {
  async fetch(request: Request) {
    if (request.method !== 'POST') return new Response('POST only', { status: 405 })
    const key = process.env.KAKAO_REST_KEY
    if (!key) return new Response('KAKAO_REST_KEY 없음', { status: 503 })
    const upstream = await fetch('https://apis-navi.kakaomobility.com/v1/waypoints/directions', {
      method: 'POST',
      headers: { Authorization: `KakaoAK ${key}`, 'Content-Type': 'application/json' },
      body: await request.text(),
    })
    return new Response(upstream.body, { status: upstream.status, headers: { 'Content-Type': 'application/json' } })
  },
}
