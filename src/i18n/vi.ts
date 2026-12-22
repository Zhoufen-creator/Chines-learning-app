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
    review: { title: 'Ôn tập', comingSoon: 'Phần ôn tập sẽ sớm ra mắt.' },
    dictionary: { title: 'Từ điển', comingSoon: 'Từ điển sẽ sớm ra mắt.' },
    progress: { title: 'Tiến độ', comingSoon: 'Phần tiến độ sẽ sớm ra mắt.' },
    settings: { title: 'Cài đặt', comingSoon: 'Phần cài đặt sẽ sớm ra mắt.' },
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
      grades: {
        again: 'Quên',
        hard: 'Khó',
        good: 'Nhớ',
        easy: 'Dễ',
      },
    },
  },
} as const;

export type ViStrings = typeof vi;
