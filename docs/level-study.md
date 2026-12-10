# 점프킹에서 읽은 착지와 낙하

Cotton Hop의 주 비교 대상은 원작 *Jump King*의 Redcrown Woods와 Colossal Drain이다. 같은 화면에서 출발점, 착지할 윗면, 실패했을 때 몸이 떨어질 수직선을 따로 짚었다. 아래의 화면 비율은 공개 플레이 캡처의 검은 여백을 제외한 육안 근삿값이다. 원작의 충돌 상자를 추출하거나 게임을 직접 플레이해 잰 수치는 아니다. 원작은 버튼을 누른 시간에 따라 도약이 달라지며, 일단 도약하면 공중에서 궤적을 고칠 수 없다. Cotton Hop에서는 여러 명이 좁은 곳에서 밀치므로 공중 방향 조작을 유지했다. [원작 공식 소개](https://www.jump-king.com/) · [원작 구간별 플레이 캡처](https://steamcommunity.com/sharedfiles/filedetails/?id=2600623040)

| 실제 구간 | 이륙과 착지 | 실패의 대가와 Cotton Hop에 적용한 점 |
|---|---|---|
| Redcrown Woods 첫 화면 | 낮은 오른쪽 디딤면에서 화면 중앙 위의 잎 선반을 노린다. 잎은 화면 폭의 약 ¼, 높이 차는 화면의 약 ⅖다. | 둘 사이에서 빗나가면 같은 화면의 모닥불 바닥에서 재시도할 수 있다. 우리 첫 점프도 옆으로 이륙해야 하지만 출발대가 넓어 즉시 다시 뛸 수 있다. [첫 화면](https://images.steamusercontent.com/ugc/1683772832941033631/F679CBA3DB67F77037583C09321B10BE459DBEDF/) |
| Redcrown Woods 둘째 화면 | 오른쪽 아래 잎 → 중앙 섬 → 왼쪽 위 잎 순으로 이동한다. 중앙과 왼쪽 착지대는 각각 화면 폭의 약 ⅙이다. 두 번 모두 약 ¼ 화면 높이를 오르지만 출발 위치가 달라진다. | 착지를 길게 하거나 짧게 하면 다음 도약에 쓸 공간도 달라진다. 우리 초반에는 첫 옆발판 → 넓은 중간 선반 → 반대편의 좁은 발판을 뒀다. 셋째 발판에 짧게 떨어져도 밑의 중간 선반에 닿는 경로를 실제 물리로 검사한다. [오른쪽 출발](https://images.steamusercontent.com/ugc/1683772832941036508/1DE64A90449F69B8CD04255BB2535375EA293F15/) · [위쪽 목표](https://images.steamusercontent.com/ugc/1683772832941036951/507A85A28D1AD0F7A0604AED163568D414C8F5AF/) |
| Colossal Drain 넷째 화면 | 오른쪽 쇠우리 윗면과 왼쪽 위 벽돌 끝은 각각 화면 폭의 약 1/15다. 해당 점프는 가로로 약 ⅓ 화면을 건넌다. | 어느 쪽으로 빗나갔는지에 따라 다른 우리에 걸리거나 중앙 통로로 떨어져 이전 구역까지 내려갈 수 있다. 우리 후반은 짧은 목표, 옆길, 아래 받침의 위치를 다르게 두고 기존 붕괴 시간을 함께 적용한다. 우리 게임의 **천장 철골**은 이 원작의 쇠우리 발판과 용도가 다르다. 아래에서 부딪히면 상승이 멈추고 위에서 내려오면 통과한다. [쇠우리 배치](https://images.steamusercontent.com/ugc/1683772832941102113/FCE9C251AEDCA3B13A5D3C8A91ECD131EC61FA0E/) · [도약 장면](https://images.steamusercontent.com/ugc/1683772832941102740/5CDE302508A06FADA82B0638EAF426A170ED163A/) · [낙하 구간 설명](https://jump-king.fandom.com/wiki/Colossal_Drain) |

Nexile의 워크숍 문서에 실린 커뮤니티 제작자 조언도 기본 블록의 배치를 먼저 설계하고 긴 낙하의 빈도를 조절하라고 제안한다. 이 게임에서는 착지대의 폭·단차·가로 거리를 먼저 바꾸고 기존 돌풍이나 망치가 없어도 경로를 고르게 했다. [워크숍 제작 팁](https://teamnexile.github.io/jk-workshop-docs/level-making/tips/)

## 같은 문제를 다르게 푼 세 게임

- **Super Mario Bros. 1-1에서 같은 구멍이 달라지는 방법.** 공개 타일 지도를 왼쪽부터 0번 열로 세면 앞쪽 네 파이프의 왼쪽 끝은 28·38·46·57열이고, 높이는 2·3·4·4칸이다. 뒤쪽 계단 사이의 138~139열과 153~154열은 모두 두 칸 폭이지만, 첫 쌍에는 바닥이 있고 다음 쌍에는 없다. 같은 도약 동작의 실패 비용만 바꾼다. 우리 코스도 초반에는 아래 받침에서 재시도가 가능하고, 후반에는 착지점을 놓친 수평 위치와 붕괴 상태가 낙하 거리를 결정한다. [닌텐도 원안 도면 84~85쪽](https://www.nintendo.co.jp/wiiu/amaj/booklet/SuperMarioMakerBooklet.pdf#page=44) · [측정한 타일 지도](https://github.com/TheVGLC/TheVGLC/blob/master/Super%20Mario%20Bros/Processed/mario-1-1.txt)
- **Celeste 1A에서 이동 장치의 목적지가 보이는 방법.** 4번 방은 낮은 왼쪽 선반, 빈 공간을 가로지르는 수평 레일, 오른쪽 벽이 한 화면에 있다. 선택 딸기 방 8b에는 서로 마주 보는 두 수직 장치와 중앙 위의 가시가 있고, 9z에서는 위쪽 수평 장치와 오른쪽 수직 장치가 딸기 홈으로 향한다. 장치가 갈 곳과 도착해서 노릴 곳을 함께 보여준다. 우리 모바일 화면도 착지 상태에서 다음 발판 쪽으로 시야를 조금 확보한다. [1A 지도](https://berrycamp.github.io/map/celeste/city/a) · [4번](https://berrycamp.github.io/img/celeste/previews/city/a/4.png) · [8b](https://berrycamp.github.io/img/celeste/previews/city/a/8b.png) · [9z](https://berrycamp.github.io/img/celeste/previews/city/a/9z.png)
- **Spelunky Classic에서 길을 보존하며 방 안을 바꾸는 방법.** 생성기는 먼저 4×4 방 격자에서 입구와 출구를 연결하고, 출입 방향에 맞는 10×8 타일 도면을 고른다. 예시 도면의 사다리와 천장 구멍 위에는 선택적으로 밀 수 있는 블록이 생긴다. Cotton Hop에서도 층마다 따로 난수를 뽑아 흩뿌리던 배치 대신 몇 번의 도약이 연결된 구간을 좌우 반전하고, 움직이는 문과 붕괴 시각까지 넣어 GOAL 경로를 다시 검사한다. [원본 생성기 분석](https://tinysubversions.com/spelunkyGen/) · [방 도면과 변주](https://tinysubversions.com/spelunkyGen2/) · [교재 3.6.1절](https://graphics.tudelft.nl/Publications-new/2016/SLTLB16/chapter03.Online.pdf)

## 우리 코스의 전후 비교

아래 그림은 같은 시드 27의 연습 코스 첫 12층을 같은 축척으로 그렸다. 게임에서 실제로 쓰는 발판 폭과 위치, 천장을 표시했다. 별도 계측은 시드 1~32에서 중앙에 한 마리를 놓고 20초 동안 점프만 눌러 최고 착지 층을 기록한다. 최소 횡이동 수치는 움직임·가속·아이템·천장을 제외하고 가능한 한 유리한 발판 끝을 선택한 기하학적 하한이다. [계측 원본](../tools/layout-results.json)

![동일한 시드로 비교한 연습 코스의 발판, 빈 공간, 철골](course-comparison.svg)
