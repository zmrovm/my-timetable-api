const Timetable = require('comcigan-parser');

module.exports = async (req, res) => {
  // 앱에서 데이터를 가져갈 수 있도록 허용 (CORS 설정)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET');

  try {
    const timetable = new Timetable();
    await timetable.init({ cache: 1000 * 60 * 10 }); // 10분간 데이터 유지

    // 1. 본인의 학교 이름으로 수정하세요
    const schools = await timetable.search('고려대학교사범대학부속고등학교');
    if (!schools || schools.length === 0) {
      return res.status(404).json({ error: '학교를 찾을 수 없습니다.' });
    }

    // 동명이인 학교가 있다면 지역명으로 필터링 (예: '서울')
    const targetSchool = schools.find((s) => s.region.includes('서울')) || schools[0];
    timetable.setSchool(targetSchool.code);

    const result = await timetable.getTimetable();
    const classTime = await timetable.getClassTime();

    // 2. 본인의 학년과 반 숫자로 수정하세요 (예: 2학년 3반 -> result[2][3])
    const grade = 2;
    const classNum = 5;

    res.status(200).json({
      school: targetSchool.name,
      grade,
      classNum,
      classTime,
      timetable: result[grade][classNum],
    });
  } catch (error) {
    res.status(500).json({ error: '시간표를 불러오는 중 오류가 발생했습니다.', detail: error.message });
  }
};
