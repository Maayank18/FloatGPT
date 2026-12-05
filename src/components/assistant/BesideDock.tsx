import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Mic, MicOff, Minimize2, Minus, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { BesideEvent } from '../../electron';

type Phase = 'idle' | 'waiting' | 'ringing' | 'incoming' | 'connecting' | 'live';
type DockSize = 'mini' | 'rest' | 'large';
type Role = 'host' | 'guest';

type Session = {
  pc: RTCPeerConnection | null;
  local: MediaStream | null;
  remote: MediaStream | null;
  ice: RTCIceCandidateInit[];
  offer: string;
  accepted: boolean;
  caller: boolean;
  answered: boolean;
  offering: boolean;
  attached: boolean;
  alive: boolean;
  ending: boolean;
  localHangup: boolean;
};

function blankSession(): Session {
  return {
    pc: null,
    local: null,
    remote: null,
    ice: [],
    offer: '',
    accepted: false,
    caller: false,
    answered: false,
    offering: false,
    attached: false,
    alive: false,
    ending: false,
    localHangup: false,
  };
}

function failureText(err: unknown): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: string }).name) : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Allow FloatGPT to use the camera and microphone, then try the call again.';
  }
  if (name === 'NotFoundError' || name === 'NotReadableError') {
    return 'The camera or microphone could not be opened. Close the app using it, or allow FloatGPT in Windows privacy settings, then try again.';
  }
  if (err instanceof Error && err.message) return err.message;
  return 'The call did not start.';
}

export function BesideDock({
  embedded = false,
  size: sizeProp,
  holdSize,
  onDragStart,
  onDragEnd,
}: {
  embedded?: boolean;
  size?: 'mini' | 'rest' | 'large';
  holdSize?: { width: number; height: number };
  onDragStart?: () => void;
  onDragEnd?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('waiting');
  const [localSize, setLocalSize] = useState<DockSize>('rest');
  const size = sizeProp || localSize;
  const [role, setRole] = useState<Role>('host');
  const [peerName, setPeerName] = useState('');
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [hot, setHot] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const phaseRef = useRef<Phase>('waiting');
  const nameRef = useRef('Float');
  const session = useRef<Session>(blankSession());
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const handlerRef = useRef<(event: BesideEvent) => void>(() => {});
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);

  const showPhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const stopTracks = () => {
    const current = session.current;
    current.alive = false;
    const pc = current.pc;
    const local = current.local;
    current.pc = null;
    current.local = null;
    current.remote = null;
    current.ice = [];
    current.offer = '';
    current.accepted = false;
    current.caller = false;
    current.answered = false;
    current.offering = false;
    current.attached = false;
    try { pc?.close(); } catch { /* already closed */ }
    local?.getTracks().forEach((track) => track.stop());
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
  };

  const releasePeer = () => {
    const current = session.current;
    const pc = current.pc;
    current.pc = null;
    current.remote = null;
    current.ice = [];
    current.offer = '';
    current.accepted = false;
    current.answered = false;
    current.offering = false;
    current.attached = false;
    current.caller = false;
    current.alive = false;
    try { pc?.close(); } catch { /* already closed */ }
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
  };

  const endCall = async () => {
    if (session.current.ending) return;
    session.current.ending = true;
    session.current.localHangup = true;
    stopTracks();
    try {
      await window.electronAPI?.beside?.endDock?.();
    } catch {
      /* the window is already closing */
    }
  };

  const ensurePc = () => {
    if (session.current.pc) return session.current.pc;
    const pc = new RTCPeerConnection({ iceServers: [] });
    session.current.pc = pc;
    session.current.alive = true;
    pc.onicecandidate = (event) => {
      if (!session.current.alive || !event.candidate) return;
      void window.electronAPI?.beside?.send({ t: 'ice', c: event.candidate.toJSON() })?.catch(() => {});
    };
    pc.ontrack = (event) => {
      if (!session.current.alive) return;
      const stream = event.streams[0] || session.current.remote || new MediaStream();
      if (!event.streams[0] && !stream.getTracks().includes(event.track)) stream.addTrack(event.track);
      session.current.remote = stream;
      if (remoteVideo.current) {
        remoteVideo.current.srcObject = stream;
        remoteVideo.current.play?.().catch(() => {});
      }
      showPhase('live');
    };
    pc.onconnectionstatechange = () => {
      if (!session.current.alive) return;
      if (pc.connectionState === 'failed') {
        setProblem('The picture could not connect. Stay on the same Wi-Fi. This room stays open.');
        releasePeer();
        setRole('host');
        showPhase('waiting');
        void window.electronAPI?.beside?.hangup()?.catch(() => {});
      }
    };
    return pc;
  };

  const attachLocal = () => {
    const pc = ensurePc();
    const stream = session.current.local;
    if (!stream || session.current.attached) return pc;
    stream.getTracks().forEach((track) => {
      const already = pc.getSenders().some((sender) => sender.track === track);
      if (!already) pc.addTrack(track, stream);
    });
    session.current.attached = true;
    return pc;
  };

  const flushIce = async () => {
    const pc = session.current.pc;
    if (!pc?.remoteDescription) return;
    const queued = session.current.ice;
    session.current.ice = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* a late candidate can be ignored */
      }
    }
  };

  const addIce = async (candidate: RTCIceCandidateInit) => {
    const pc = session.current.pc;
    if (!pc || !pc.remoteDescription) {
      session.current.ice.push(candidate);
      return;
    }
    try {
      await pc.addIceCandidate(candidate);
    } catch {
      /* a late candidate can be ignored */
    }
  };

  const paintLocal = () => {
    const stream = session.current.local;
    const node = localVideo.current;
    if (!stream || !node) return;
    node.srcObject = stream;
    node.play?.().catch(() => {});
  };

  const openMedia = async () => {
    if (session.current.local) return session.current.local;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { ideal: 640 }, height: { ideal: 360 } },
      });
    } catch (cameraErr) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        setCamOn(false);
        setNote('The camera did not open. The call continues with voice.');
      } catch {
        throw cameraErr;
      }
    }
    session.current.local = stream;
    paintLocal();
    setMicOn(stream.getAudioTracks().some((track) => track.enabled));
    setCamOn(stream.getVideoTracks().some((track) => track.enabled));
    return stream;
  };

  const sendOffer = async () => {
    if (session.current.offering || session.current.ending) return;
    session.current.offering = true;
    session.current.caller = true;
    showPhase('connecting');
    try {
      await openMedia();
      const pc = attachLocal();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdp = pc.localDescription?.sdp || '';
      const sent = await window.electronAPI?.beside?.send({ t: 'offer', sdp });
      if (!sent?.ok) throw new Error(sent?.error || 'The call is not connected.');
    } catch (err) {
      session.current.offering = false;
      setProblem(failureText(err));
      releasePeer();
      showPhase('waiting');
    }
  };

  const answerOffer = async (sdp: string) => {
    session.current.offer = sdp;
    if (!session.current.accepted || session.current.answered || !session.current.local) return;
    session.current.answered = true;
    try {
      const pc = attachLocal();
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await flushIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      const sent = await window.electronAPI?.beside?.send({ t: 'answer', sdp: pc.localDescription?.sdp || '' });
      if (!sent?.ok) throw new Error(sent?.error || 'The call is not connected.');
    } catch (err) {
      setProblem(failureText(err));
      releasePeer();
      setRole('host');
      showPhase('waiting');
    }
  };

  const sendOfferRef = useRef(sendOffer);
  const answerOfferRef = useRef(answerOffer);
  sendOfferRef.current = sendOffer;
  answerOfferRef.current = answerOffer;

  handlerRef.current = (event) => {
    if (event.kind === 'peers') return;
    if (event.kind === 'code' && event.code) {
      setOwnCode(event.code);
      return;
    }
    if (event.kind === 'phase') {
      if (event.peerName) setPeerName(event.peerName);
      if (event.phase === 'ringing') {
        session.current.caller = true;
        setRole('guest');
        setProblem('');
        if (phaseRef.current === 'idle' || phaseRef.current === 'waiting' || phaseRef.current === 'ringing') showPhase('waiting');
      } else if (event.phase === 'incoming') {
        session.current.caller = false;
        setRole('host');
        setProblem('');
        setNote('');
        showPhase('incoming');
      } else if (event.phase === 'idle') {
        releasePeer();
        setRole('host');
        if (session.current.local) showPhase('waiting');
        if (event.error) setProblem(event.error);
      }
      return;
    }
    if (event.kind === 'closed') {
      if (session.current.localHangup) return;
      releasePeer();
      setRole('host');
      if (session.current.local) showPhase('waiting');
      setNote((current) => current || 'They left. This room stays open.');
      return;
    }
    const message = event.message;
    if (!message || session.current.localHangup) return;
    if (message.t === 'ready' && session.current.caller) {
      if (message.name) setPeerName(message.name);
      sendOfferRef.current().catch(() => {});
      return;
    }
    if (message.t === 'offer' && message.sdp) {
      answerOfferRef.current(message.sdp).catch(() => {});
      return;
    }
    if (message.t === 'answer' && message.sdp && session.current.pc) {
      session.current.pc.setRemoteDescription({ type: 'answer', sdp: message.sdp })
        .then(() => flushIce())
        .catch(() => {});
      return;
    }
    if (message.t === 'ice' && message.c) {
      addIce(message.c).catch(() => {});
      return;
    }
    if (message.t === 'decline') setNote('They declined. This room stays open.');
    if (message.t === 'hangup') setNote('They left. This room stays open.');
  };

  const accept = async () => {
    if (session.current.accepted || session.current.ending) return;
    setProblem('');
    session.current.accepted = true;
    session.current.caller = false;
    showPhase('connecting');
    try {
      const sent = await window.electronAPI?.beside?.send({ t: 'ready', name: nameRef.current });
      if (!sent?.ok) throw new Error(sent?.error || 'The call is not connected.');
      await openMedia();
      if (session.current.offer) await answerOffer(session.current.offer);
    } catch (err) {
      setProblem(failureText(err));
      releasePeer();
      showPhase('waiting');
    }
  };

  const acceptRef = useRef(accept);
  acceptRef.current = accept;

  useEffect(() => {
    if (embedded) return;
    document.documentElement.setAttribute('data-electron', '');
    document.title = 'Beside';
  }, [embedded]);

  useEffect(() => {
    const api = window.electronAPI?.beside;
    if (!api?.claim) {
      setProblem('Restart FloatGPT, then open Beside again.');
      return;
    }
    let cancelled = false;
    api.claim().then(async (ticket) => {
      if (cancelled || !ticket?.ok) return;
      nameRef.current = (ticket.name || 'Float').slice(0, 32);
      const guest = ticket.action === 'guest';
      setRole(guest ? 'guest' : 'host');
      session.current.caller = guest;
      showPhase('waiting');
      try {
        await api.setName(nameRef.current);
        await openMedia();
        if (cancelled) return;
        if (guest) {
          const result = await api.join(ticket.code || '');
          if (cancelled) return;
          if (!result?.ok) setProblem(result?.error || 'That code did not connect.');
        }
      } catch (err) {
        if (!cancelled) setProblem(failureText(err));
      }
    }).catch(() => {
      if (!cancelled) setProblem('Restart FloatGPT, then open Beside again.');
    });
    const unsub = api.onEvent((event) => {
      if (!cancelled) handlerRef.current(event);
    });
    const unsubEnd = api.onLocalEnd?.(() => {
      session.current.localHangup = true;
      stopTracks();
    });
    const onHide = () => {
      session.current.localHangup = true;
      stopTracks();
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      cancelled = true;
      unsub();
      unsubEnd?.();
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  useEffect(() => {
    if (phase === 'incoming') acceptRef.current();
  }, [phase]);

  useEffect(() => {
    paintLocal();
    const remote = remoteVideo.current;
    if (remote && session.current.remote) {
      remote.srcObject = session.current.remote;
      remote.play?.().catch(() => {});
    }
  }, [phase, size]);

  const resize = async (next: DockSize) => {
    setLocalSize(next);
    try {
      await window.electronAPI?.beside?.setDockSize?.(next);
    } catch {
      /* the window stays at the previous size */
    }
  };

  const toggleTrack = (kind: 'audio' | 'video') => {
    const tracks = kind === 'audio'
      ? session.current.local?.getAudioTracks() || []
      : session.current.local?.getVideoTracks() || [];
    if (tracks.length === 0) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach((track) => { track.enabled = enabled; });
    if (kind === 'audio') setMicOn(enabled);
    else setCamOn(enabled);
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    drag.current = { dx: event.clientX, dy: event.clientY, moved: false };
    onDragStart?.();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    if (embedded) {
      window.electronAPI?.setWindowPosition(event.screenX - event.clientX, event.screenY - event.clientY, holdSize);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current) return;
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 0) drag.current.moved = true;
    if (embedded) {
      window.electronAPI?.setWindowPosition(event.screenX - drag.current.dx, event.screenY - drag.current.dy, holdSize);
      return;
    }
    window.electronAPI?.beside?.moveDock?.(event.screenX - drag.current.dx, event.screenY - drag.current.dy);
  };

  const onPointerUp = () => {
    const active = drag.current;
    drag.current = null;
    if (active && embedded) {
      onDragEnd?.();
      return;
    }
    if (active && !active.moved && size === 'mini') void resize('rest');
  };

  const face = phase === 'live';
  const showControls = embedded || size === 'mini' || hot || phase !== 'live';
  const status = problem || note;
  const presence = face ? (peerName || 'In call') : role === 'guest' ? 'Joining' : 'Waiting';
  const localClass = size === 'mini'
    ? (face ? 'hidden' : 'absolute left-1.5 top-1/2 z-0 h-10 w-10 -translate-y-1/2 rounded-full object-cover')
    : face
      ? 'absolute top-2 right-2 z-10 h-14 w-24 rounded-md object-cover border border-white/15'
      : 'absolute inset-0 h-full w-full object-cover';
  const remoteClass = size === 'mini'
    ? (face ? 'absolute left-1.5 top-1/2 z-0 h-10 w-10 -translate-y-1/2 rounded-full object-cover' : 'hidden')
    : face
      ? 'absolute inset-0 h-full w-full object-cover'
      : 'hidden';

  return (
    <div
      className="h-full w-full cursor-grab select-none active:cursor-grabbing"
      style={{ overflow: 'hidden' }}
      onMouseEnter={() => setHot(true)}
      onMouseLeave={() => setHot(false)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div className="relative h-full w-full overflow-hidden rounded-2xl border border-white/15 bg-[#121212]">
        <video ref={remoteVideo} autoPlay playsInline draggable={false} className={`${remoteClass} bg-[#121212]`} style={{ maxWidth: '100%', maxHeight: '100%' }} />
        <video
          ref={localVideo}
          autoPlay
          playsInline
          muted
          draggable={false}
          className={`${localClass} bg-[#121212]`}
          style={{
            maxWidth: '100%',
            maxHeight: '100%',
            width: localClass.includes('inset-0') ? '100%' : undefined,
            height: localClass.includes('inset-0') ? '100%' : undefined,
            objectFit: 'cover',
            transform: localClass === 'hidden'
              ? undefined
              : size === 'mini'
                ? 'translateY(-50%) scaleX(-1)'
                : 'scaleX(-1)',
          }}
        />

        {size === 'mini' ? (
          <div className="relative z-10 flex h-full items-center gap-1.5 pl-[52px] pr-1.5">
            <p className="min-w-0 flex-1 truncate text-[12px] font-medium text-white">{presence}</p>
            <button type="button" onClick={() => toggleTrack('audio')} className="electron-no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white" aria-label={micOn ? 'Mute' : 'Unmute'}>
              {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            </button>
            <button type="button" onClick={() => resize('rest')} className="electron-no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Expand the call">
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => endCall()} className="electron-no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-white" aria-label="End the call">
              <PhoneOff className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <>
            {face && peerName && (
              <p className="absolute left-2 top-2 z-10 max-w-[46%] truncate rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white">{peerName}</p>
            )}
            {status ? (
              <p className="pointer-events-none absolute inset-x-3 bottom-12 z-20 text-center">
                <span className="inline-block max-w-full truncate rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white/90">{status}</span>
              </p>
            ) : (phase === 'waiting' || phase === 'ringing') ? (
              <p className="pointer-events-none absolute inset-x-3 bottom-12 z-10 text-center">
                <span className="rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white/90">
                  {role === 'guest' ? 'Joining their room' : 'Waiting for them'}
                </span>
              </p>
            ) : (phase === 'connecting' || phase === 'incoming') ? (
              <p className="pointer-events-none absolute inset-x-3 bottom-12 z-10 text-center">
                <span className="rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white">Connecting</span>
              </p>
            ) : null}
            <div className={`absolute inset-x-0 bottom-0 z-20 flex items-center justify-center gap-1.5 bg-gradient-to-t from-black/80 to-transparent px-2 pb-2 pt-7 transition-opacity ${showControls ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
              <button type="button" onClick={() => toggleTrack('audio')} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white" aria-label={micOn ? 'Mute' : 'Unmute'}>
                {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              </button>
              <button type="button" onClick={() => toggleTrack('video')} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white" aria-label={camOn ? 'Turn the camera off' : 'Turn the camera on'}>
                {camOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
              </button>
              <button type="button" onClick={() => resize('mini')} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Shrink the call to a bar">
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => resize(size === 'large' ? 'rest' : 'large')} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white" aria-label={size === 'large' ? 'Make the call smaller' : 'Make the call larger'}>
                {size === 'large' ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
              <button type="button" onClick={() => endCall()} className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-white" aria-label="End the call">
                <PhoneOff className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
