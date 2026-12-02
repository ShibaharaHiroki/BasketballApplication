import { useRef } from 'react';
import { Button, Input, Text } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useLoadLocalFiles } from '../../hooks/useDataActions';
import PanelSection from '../common/PanelSection';

/** 利用者の PC の試合データを選んで読み込む。ファイルはサーバーに送らない */
const DataFileSelector = () => {
  const { isLoading } = useAppContext();
  const loadLocalFiles = useLoadLocalFiles();
  const fileInput = useRef(null);

  const handleFilesChosen = (e) => {
    const files = [...e.target.files];
    e.target.value = ''; // 同じファイルをもう一度選べるようにする
    loadLocalFiles(files);
  };

  return (
    <PanelSection title="試合データ">
      <Input
        ref={fileInput}
        type="file"
        multiple
        accept=".csv,.xlsx,.xlsm"
        display="none"
        data-testid="local-file-input"
        onChange={handleFilesChosen}
      />
      <Button colorScheme="blue" size="sm" w="100%" onClick={() => fileInput.current.click()} isLoading={isLoading}>
        PC のファイルを読み込む
      </Button>
      <Text fontSize="xs" color="gray.500" mt={2}>
        試合データのフォルダを開き、Ctrl + A でまとめて選べます。game_list.xlsx も選ぶと、対戦日と大会名が表示されます。
      </Text>
      <Text fontSize="xs" color="gray.500" mt={1}>
        選んだファイルはこのブラウザの中だけで使い、サーバーには送りません。画面を閉じると消えます。
      </Text>
    </PanelSection>
  );
};

export default DataFileSelector;
