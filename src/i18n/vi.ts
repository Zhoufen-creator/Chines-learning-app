import type { BadgeId } from '../lib/rewards/badges';
import { build } from './games/build';
import { fill } from './games/fill';
import { hanviet } from './games/hanviet';
import { listenPick } from './games/listenPick';
import { match } from './games/match';
import { speed } from './games/speed';
import { tone } from './games/tone';

export const vi = {
  appName: 'Học tiếng Trung',
  nav: {
    ariaLabel: 'Điều hướng chính',
    today: 'Hôm nay',
    journey: 'Hành trình',
    review: 'Ôn tập',
    dictionary: 'Từ điển',
    progress: 'Tiến độ',
    settings: 'Cài đặt',
  },
  shell: {
    notSaved:
      'Tiến độ chưa được lưu trên thiết bị này. Bạn vẫn học được, nhưng tiến độ sẽ mất khi đóng trang.',
  },
  pages: {
    today: { title: 'Hôm nay', comingSoon: 'Trang này sẽ sớm ra mắt.' },
    journey: {
      title: 'Hành trình',
      comingSoon: 'Bản đồ hành trình sẽ sớm ra mắt.',
      levelLabel: 'HSK',
      tabsLabel: 'Chọn cấp HSK',
      legTitle: 'Chặng',
      cities: { 1: 'Bắc Kinh', 2: 'Thượng Hải', 3: 'Thành Đô' },
      mapLabel: 'Các điểm dừng',
      loading: 'Đang tải hành trình...',
      loadError: 'Không tải được nội dung. Hãy thử lại sau.',
      statusLabel: 'Trạng thái',
      status: {
        'not-started': 'Chưa học',
        'in-progress': 'Đang học',
        completed: 'Đã xong',
      },
      nextStop: 'Điểm dừng tiếp theo',
    },
    lesson: {
      title: 'Bài học',
      loading: 'Đang tải bài học...',
      loadError: 'Không tải được bài học. Hãy thử lại sau.',
      notFound: 'Không tìm thấy bài học này.',
      backToJourney: 'Về hành trình',
      partsLabel: 'Các phần của bài',
      parts: {
        'tu-moi': 'Từ mới',
        nghe: 'Nghe & thanh điệu',
        'hoi-thoai': 'Hội thoại',
        'kiem-tra': 'Kiểm tra',
      },
      stage: 'Chặng',
      cardsLeft: 'Thẻ còn lại',
      saveError: 'Không lưu được kết quả. Hãy chấm lại thẻ này.',
      completeError:
        'Chưa lưu được tiến độ phần Từ mới. Hãy mở lại bài để thử lại.',
      allDone: 'Bạn đã học hết từ mới của bài này.',
      noWords: 'Bài này chưa có từ mới.',
      summary: {
        title: 'Xong chặng',
        studied: 'Từ đã học',
        correct: 'Nhớ ngay lần đầu',
        xp: 'XP nhận được',
        newBadges: 'Huy hiệu mới',
        nextStage: 'Chặng tiếp theo',
        partDone: 'Bạn đã xong phần Từ mới!',
        nextPart: 'Sang phần Nghe & thanh điệu',
      },
      listening: {
        questionsLeft: 'Câu còn lại',
        allDone: 'Bạn đã xong phần Nghe & thanh điệu của bài này.',
        completeError:
          'Chưa lưu được tiến độ phần Nghe & thanh điệu. Hãy mở lại bài để thử lại.',
        partDone: 'Bạn đã xong phần Nghe & thanh điệu!',
        nextPart: 'Sang phần Hội thoại',
        voiceNotice: {
          title: 'Máy chưa có giọng đọc tiếng Trung',
          body: 'Hãy cài giọng Chinese (China) trong phần cài đặt giọng nói của thiết bị để nghe phát âm. Trong lúc đó, các chặng này dùng thẻ từ thay cho trò chơi cần nghe.',
        },
      },
      dialogue: {
        practice: 'Luyện tập',
        practiceAgain: 'Luyện tập lại',
        practiceHeading: 'Luyện tập hội thoại',
        questionsLeft: 'Câu còn lại',
        allDone: 'Bạn đã xong phần Hội thoại của bài này.',
        completeError:
          'Chưa lưu được tiến độ phần Hội thoại. Hãy mở lại bài để thử lại.',
        partDone: 'Bạn đã xong phần Hội thoại!',
        nextPart: 'Sang phần Kiểm tra',
        backToReader: 'Xem lại hội thoại',
      },
      quiz: {
        intro:
          'Bài kiểm tra gồm tối đa 10 câu từ các trò chơi. Đúng từ 80% trở lên thì bài được đánh dấu xong. Bạn làm lại được không giới hạn.',
        bestScore: 'Điểm cao nhất',
        noScore: 'Bạn chưa làm bài kiểm tra này.',
        start: 'Bắt đầu kiểm tra',
        noQuestions: 'Chưa tạo được câu hỏi kiểm tra cho bài này.',
        questionsLeft: 'Câu còn lại',
        resultTitle: 'Kết quả kiểm tra',
        score: 'Điểm',
        correctCount: 'Số câu đúng',
        xp: 'XP nhận được',
        pass: 'Đạt rồi! Bài học này đã được đánh dấu xong.',
        fail: 'Chưa đạt 80%. Hãy ôn lại các từ dưới đây rồi thử lại nhé.',
        missedHeading: 'Từ cần ôn lại',
        noMissed: 'Bạn không sai từ nào.',
        retry: 'Làm lại',
        newBadges: 'Huy hiệu mới',
        backToJourney: 'Về hành trình',
        saveError:
          'Chưa lưu được kết quả kiểm tra. Hãy kiểm tra lại bộ nhớ của trình duyệt rồi làm lại.',
      },
    },
    review: {
      title: 'Ôn tập',
      loading: 'Đang tải các từ cần ôn...',
      loadError: 'Không tải được các từ cần ôn. Hãy thử lại sau.',
      due: {
        title: 'Từ đến hạn',
        count: 'Số từ đến hạn',
        note: 'Mỗi lượt ôn tối đa 20 từ, từ đến hạn sớm nhất đi trước.',
        start: 'Bắt đầu ôn tập',
        questionsLeft: 'Câu còn lại',
        empty: 'Hiện chưa có từ nào đến hạn ôn.',
        emptyHint: 'Hãy học thêm từ mới trong hành trình, rồi quay lại đây.',
        toJourney: 'Về hành trình',
      },
      summary: {
        title: 'Xong lượt ôn tập',
        studied: 'Từ đã ôn',
        correct: 'Nhớ ngay lần đầu',
        xp: 'XP nhận được',
        newBadges: 'Huy hiệu mới',
        back: 'Quay lại trang Ôn tập',
      },
      speed: {
        best: 'Kỷ lục của bạn',
        noBest: 'Bạn chưa có kỷ lục.',
        needWords: 'Cần ít nhất 4 từ đã học để chơi thử thách này.',
        resultTitle: 'Kết quả thử thách',
        xp: 'XP nhận được',
        newRecord: 'Kỷ lục mới!',
        playAgain: 'Chơi lại',
        saveError:
          'Chưa lưu được kết quả thử thách. Hãy kiểm tra lại bộ nhớ của trình duyệt.',
        newBadges: 'Huy hiệu mới',
      },
    },
    dictionary: { title: 'Từ điển', comingSoon: 'Từ điển sẽ sớm ra mắt.' },
    progress: { title: 'Tiến độ', comingSoon: 'Phần tiến độ sẽ sớm ra mắt.' },
    settings: { title: 'Cài đặt', comingSoon: 'Phần cài đặt sẽ sớm ra mắt.' },
  },
  /** Badge names by badge id (see src/lib/rewards/badges.ts). */
  badges: {
    'first-lesson': 'Bài học đầu tiên',
    'leg-1': 'Xong chặng Bắc Kinh',
    'leg-2': 'Xong chặng Thượng Hải',
    'leg-3': 'Xong chặng Thành Đô',
    'words-100': '100 từ đã thuộc',
    'words-500': '500 từ đã thuộc',
    'streak-7': '7 ngày liên tiếp',
    'streak-30': '30 ngày liên tiếp',
    'speed-20': 'Kỷ lục 60 giây từ 20 trở lên',
  } satisfies Record<BadgeId, string>,
  /** Strings shared by every game except the flashcard. */
  gameCommon: {
    feedback: {
      correct: 'Đúng rồi',
      incorrect: 'Chưa đúng',
      correctAnswerLabel: 'Đáp án đúng',
      continue: 'Tiếp tục',
    },
    unavailable: 'Trò chơi này chưa sẵn sàng.',
  },
  dialogue: {
    episode: 'Tập',
    togglesLabel: 'Tuỳ chọn hiển thị',
    pinyin: 'Pinyin',
    meaning: 'Nghĩa',
    listen: 'Nghe',
    listenSlow: 'Nghe chậm',
    listenLine: 'Nghe câu này',
    listenLineSlow: 'Nghe chậm câu này',
    listenAll: 'Nghe cả bài',
    stop: 'Dừng',
    linesLabel: 'Các câu hội thoại',
    popover: {
      pinyinLabel: 'Pinyin',
      hanVietLabel: 'Hán Việt',
      meaningLabel: 'Nghĩa',
      listen: 'Nghe',
      close: 'Đóng',
    },
  },
  games: {
    flashcard: {
      title: 'Thẻ từ',
      flip: 'Lật thẻ',
      flipHint: 'Nhấn Space hoặc Enter để lật thẻ',
      gradeHint: 'Nhấn phím 1 đến 4 để tự chấm',
      pinyinLabel: 'Pinyin',
      hanVietLabel: 'Hán Việt',
      meaningLabel: 'Nghĩa',
      exampleLabel: 'Ví dụ',
      mnemonicLabel: 'Mẹo nhớ',
      gradeGroupLabel: 'Tự chấm',
      listen: 'Nghe',
      listenSlow: 'Nghe chậm',
      listenGroupLabel: 'Nghe từ',
      listenExample: 'Nghe',
      listenExampleLabel: 'Nghe câu ví dụ',
      grades: {
        again: 'Quên',
        hard: 'Khó',
        good: 'Nhớ',
        easy: 'Dễ',
      },
    },
    // Each other game keeps its strings in src/i18n/games/<name>.ts.
    match,
    'listen-pick': listenPick,
    tone,
    hanviet,
    build,
    fill,
    speed,
  },
} as const;

export type ViStrings = typeof vi;
