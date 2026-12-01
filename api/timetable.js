const iconv = require('iconv-lite');

// 1. 본인의 학교 이름, 학년, 반으로 수정하세요
const SCHOOL_NAME = '고려대학교사범대학부속고등학교';
const REGION_FILTER = '서울';
const GRADE = 2;
const CLASS_NUM = 5;

function encodeEucKr(str) {
  const buf = iconv.encode(str, 'euc-kr');
  return Array.from(buf)
    .map((b) => '%' + b.toString(16).toUpperCase().padStart(2, '0'))
    .join('');
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');

  try {
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ko-KR,ko;q=0.9',
    };

    // 1. 컴시간학생.kr 접속 후 내부 FRAME 주소 추출
    let targetUrl = 'http://comci.net:4082/st';
    try {
      const entryRes = await fetch('http://컴시간학생.kr', { headers });
      const entryHtml = await entryRes.text();
      const frameMatch = entryHtml.match(/<FRAME[^>]+src=['"]([^'"]+)['"]/i);
      if (frameMatch && frameMatch[1]) {
        targetUrl = frameMatch[1];
      }
    } catch (e) {
      // 기본 targetUrl 사용
    }

    // 2. 실제 컴시간 데이터 페이지(/st) 접속
    const initRes = await fetch(targetUrl, { headers });
    const activeUrl = new URL(initRes.url);
    const baseUrl = `${activeUrl.protocol}//${activeUrl.host}`;

    const initBuf = Buffer.from(await initRes.arrayBuffer());
    const html = iconv.decode(initBuf, 'euc-kr');

    // 3. 고유 숫자 패턴으로 식별 코드와 검색 경로 추출
    const prefixMatch = html.match(/['"](\d+_)['"]/);
    const routeMatch = html.match(/['"]\.\/(\d+\?\d+l)['"]/);

    if (!prefixMatch || !routeMatch) {
      return res.status(500).json({
        error: '실제 시간표 페이지에서 경로를 추출하지 못했습니다.',
        debug: {
          status: initRes.status,
          connectedUrl: initRes.url,
          htmlPreview: html.replace(/\s+/g, ' ').slice(0, 500),
        },
      });
    }

    const scPrefix = prefixMatch[1]; // 예: 73629_
    const searchRoute = routeMatch[1]; // 예: 36179?17384l
    const scriptId = searchRoute.split('?')[0]; // 예: 36179

    // 동적 데이터 키 추출 (교사명, 과목명, 시간표)
    const teacherKeyMatch = html.match(/성명\s*=\s*자료\.(자료\d+)/);
    const subjectKeyMatch = html.match(/긴과목명\s*=\s*자료\.(자료\d+)/) || html.match(/과목명\s*=\s*자료\.(자료\d+)/);
    const timeTableKeys = [...html.matchAll(/자료\.(자료\d+)\[학년\]/g)].map((m) => m[1]);
    const uniqueTableKeys = [...new Set(timeTableKeys)];

    const reqHeaders = { ...headers, Referer: targetUrl };

    // 4. 학교 코드 검색
    const encodedSchool = encodeEucKr(SCHOOL_NAME);
    const searchRes = await fetch(`${baseUrl}/${searchRoute}${encodedSchool}`, { headers: reqHeaders });
    const searchText = await searchRes.text();
    const searchJson = JSON.parse(searchText.substring(0, searchText.lastIndexOf('}') + 1));

    const schools = searchJson['학교검색'] || [];
    if (schools.length === 0) {
      return res.status(404).json({ error: '학교를 찾을 수 없습니다. SCHOOL_NAME을 확인해 주세요.' });
    }

    const target = schools.find((s) => String(s[1]).includes(REGION_FILTER)) || schools[0];
    const schoolCode = target[3];

    // 5. 시간표 데이터 요청
    const param = Buffer.from(`${scPrefix}${schoolCode}_0_1`).toString('base64');
    const dataRes = await fetch(`${baseUrl}/${scriptId}?${param}`, { headers: reqHeaders });
    const dataText = await dataRes.text();
    const dataJson = JSON.parse(dataText.substring(0, dataText.lastIndexOf('}') + 1));

    const teachers = dataJson[teacherKeyMatch ? teacherKeyMatch[1] : '자료446'] || [];
    const subjects = dataJson[subjectKeyMatch ? subjectKeyMatch[1] : '자료492'] || [];
    const divider = dataJson['분리'] || 100;

    const currentTable = dataJson[uniqueTableKeys[0]] || {};
    const originalTable = dataJson[uniqueTableKeys[1]] || currentTable;

    const days = ['월', '화', '수', '목', '금'];
    const formattedTimetable = {};

    for (let d = 1; d <= 5; d++) {
      const dayPeriods = [];
      const curDay = currentTable?.[GRADE]?.[CLASS_NUM]?.[d] || [];
      const origDay = originalTable?.[GRADE]?.[CLASS_NUM]?.[d] || [];

      for (let p = 1; p <= 8; p++) {
        const code = curDay[p] || 0;
        const origCode = origDay[p] || 0;
        if (!code) continue;

        const subjIdx = code % divider;
        const teachIdx = Math.floor(code / divider);

        dayPeriods.push({
          period: p,
          subject: subjects[subjIdx] || '',
          teacher: teachers[teachIdx] || '',
          changed: origCode !== 0 && code !== origCode,
        });
      }
      formattedTimetable[days[d - 1]] = dayPeriods;
    }

    res.status(200).json({
      school: target[2],
      grade: GRADE,
      classNum: CLASS_NUM,
      classTime: dataJson['일과시간'] || [],
      timetable: formattedTimetable,
    });
  } catch (error) {
    res.status(500).json({
      error: '시간표 처리 중 오류가 발생했습니다.',
      detail: error.message,
    });
  }
};
