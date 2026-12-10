# 공개 GitHub Pages와 실기기 접속 확인

이 절차는 배포된 페이지에서 iPhone, Android, 관전 노트북의 조합을 검증하기 위한 것이다. 로컬 Chrome의 세 탭과 390px 터치 에뮬레이션 결과는 README에 따로 기록한다.

1. 배포를 승인한 저장소 관리자가 확인할 커밋을 GitHub에 올린다. 저장소의 **Settings → Pages → Deploy from a branch**에서 해당 브랜치와 **/(root)** 를 선택한다. 배포 기록의 커밋과 공개 HTTPS 주소를 남긴다. [Jury Up! 공개 주소](https://deathart76.github.io/jury-up/)를 세 기기에서 각각 연다. 프로젝트 사이트라면 주소 끝에 저장소 이름과 슬래시가 붙는다. 브라우저에 열어 둔 이전 게임 탭이 있으면 새로고침한다. [GitHub Pages 공식 설정](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
2. **같은 일반 Wi-Fi**에서 iPhone Safari가 방을 만들고 Android Chrome이 같은 색으로 입장해 중복 거절을 확인한다. 다른 색으로 다시 들어가고 노트북은 같은 네 자리 코드로 관전한다. 테스트 중개기나 추가 지연 설정 없이 배포 페이지 기본값을 사용한다. 각 기기의 모델, OS, 브라우저 버전, 세로 화면 CSS 너비, 접속 성공 여부와 소요 시간을 기록한다.
3. 방장이 시작한다. 추가 탭 하나로 경기 중 입장을 시도해 거절 안내를 확인한다. 휴대폰에서 방향과 점프를 함께 길게 눌러 즉시 움직이는지, 화면을 옆으로 밀어도 가로 스크롤이 없는지, 순위·맵·터치 버튼이 보이는지 확인한다. 같은 발판 가장자리에서 한 플레이어가 다른 플레이어를 밀어 떨어뜨린 뒤 상대와 관전 화면을 함께 기록한다.
4. 분홍 도약 사탕을 연속으로 주워 중첩 수·남은 시간·점프 높이를 확인하고, 다른 높이에 있는 두 토끼 중 우주 경계에 먼저 도달한 토끼만 장비를 착용하는지 확인한다. 열린 왕복문에서 위쪽 발판에 오르고 닫힌 때 같은 자리에서 막히는지 본다. 철골 밑에서 뛰어 머리가 막히는 장면과 **위에서 떨어져 철골을 통과하고 아래 일반 발판에 착지하는 장면**을 기록한다. 한 명이 탈락하면 실제 버튼으로 솜사탕을 던진다. 세 화면에서 투척자·피격자·기절 상태를 비교하고, 탈락자의 남은 쿨타임과 관전자 화면에 던지기 버튼이 없는지도 본다. 유성의 점선과 낙하, 선글라스 토끼의 조준과 발사를 관찰하고 결승 갑판을 위로 통과한 뒤 실제로 착지해야 종료되는지 확인한다. 경기 종료 때 세 화면의 우승자와 **전체 순서**를 비교한다. 방장이 다시 하기를 눌러 같은 코드와 사람이 유지되는지, 다음 판에서 방장 탭을 닫으면 두 기기에 종료 안내가 뜨는지와 소요 시간을 기록한다.
5. **서로 다른 네트워크**에서 새 방으로 반복한다. iPhone과 노트북은 Wi-Fi에 두고 Android의 Wi-Fi를 끄고 LTE/5G 표시를 확인한 **뒤에** 새 방에 접속한다. 이어 Android를 이동통신망의 방장으로 바꿔 iPhone과 노트북이 입장하는 경우도 확인한다. 같은 기기라도 방장 방향과 망에 따라 직접 연결 성공 여부가 달라질 수 있다. [PeerJS 연결 과정](https://peerjs.com/client/getting-started) · [WebRTC와 TURN](https://webrtc.org/getting-started/turn-server)
6. 화면 기록은 사람을 식별할 수 없는 테스트 닉네임으로 남긴다. 오류가 있으면 어느 단계·기기·망이었는지와 UI 메시지 원문을 기록한다. 정적 파일이 404라면 배포 경로와 상대 주소부터 확인한다. 방 만들기가 실패하면 공개 중개기 연결을, 코드는 생겼는데 참가가 시간 초과하면 브라우저의 WebRTC 연결 상태를 확인한다. 오류에 표시된 [REG]·[ICE]·[JOIN]·[ROOM]과 방장의 대기실 상태를 기록한다. 서로 다른 망에서 직접 경로가 막힌 경우 공개 TURN 후보의 가용성도 영향을 준다.
7. 기기 성능은 별도 측정한다. 같은 커밋의 `?mode=demo&seed=27`을 실제 휴대폰에서 끝까지 실행하고 Android는 원격 Chrome Performance, iPhone은 Mac의 Safari Web Inspector Timelines로 프레임을 기록한다. 프로파일링 여부·측정 시간·프레임 수·기기 온도 상태를 명시하고 평균 프레임 간격을 측정 시간/간격 수로 계산한다. 실제 8인 통신 부하는 별도로 플레이어 기기 8대와 관전 1대로 재현한다. [Android 연결](https://developer.chrome.com/docs/devtools/remote-debugging/) · [Chrome 성능 기록](https://developer.chrome.com/docs/devtools/performance/reference) · [iPhone 연결](https://webkit.org/web-inspector/enabling-web-inspector/) · [Safari 타임라인](https://webkit.org/web-inspector/timelines-tab/)

| 기록할 실행 | 현재 상태 | 기입할 증거 |
|---|---|---|
| 공개 주소, 같은 Wi-Fi의 iPhone 방장·Android 참가·노트북 관전 | 미검증 | 커밋, 배포 URL, 기기/브라우저, 3개 화면의 결과와 연결 시간 |
| 공개 주소, Wi-Fi 방장과 이동통신 참가자 / 이동통신 방장과 Wi-Fi 참가자 | 두 방향 모두 미검증 | 망·방장 방향별 입장/종료 결과, 실패한 단계와 화면 문구 |
| 실기기의 터치·프레임, 실제 8인전 | 미검증 | 기기별 조작 기록, 프레임 통계, 최종 순위와 재경기 결과 |
