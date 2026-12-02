import { ChakraProvider, Flex } from '@chakra-ui/react';
import { AppProvider } from './context/AppContext';
import Sidebar from './components/Sidebar';
import MainPanel from './components/MainPanel';

const AppContent = () => (
  <Flex h="100vh" overflow="hidden">
    <Sidebar />
    <MainPanel />
  </Flex>
);

// ログインはサーバーの Basic 認証で行う（DEPLOY.md）
const App = () => (
  <ChakraProvider>
    <AppProvider>
      <AppContent />
    </AppProvider>
  </ChakraProvider>
);

export default App;
