import { preconnect, preload } from 'react-dom';
import HeroExperience from '@/components/HeroExperience';

export default function Home() {
  // Start the drone download with the HTML, in parallel with the JavaScript.
  preconnect('https://ik.imagekit.io', { crossOrigin: 'anonymous' });
  preload('/models/drone-quad.glb', { as: 'fetch', crossOrigin: 'anonymous' });
  return (
    <main>
      <HeroExperience />
    </main>
  );
}
