import { ExternalLink } from 'lucide-react';

export function SpotifyLink({ uri, title }: { uri: string; title: string }) {
  const match = /^spotify:(track|episode|artist):([a-zA-Z0-9]{22})$/.exec(uri);
  if (!match) return null;
  return (
    <a href={`https://open.spotify.com/${match[1]}/${match[2]}`}
      className="btn btn-ghost btn-icon" target="_blank" rel="noopener noreferrer"
      onClick={event => event.stopPropagation()} title="Open in Spotify"
      aria-label={`Open ${title} in Spotify`}>
      <ExternalLink size={15} />
    </a>
  );
}
