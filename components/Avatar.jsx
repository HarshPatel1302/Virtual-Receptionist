'use client';

import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import { TalkingHead } from '@/lib/talkinghead/talkinghead.mjs';

const Avatar = forwardRef(({ avatarOptions = {}, onInit = null }, ref) => {
  const containerRef = useRef(null);
  const headRef = useRef(null);

  useImperativeHandle(ref, () => ({
    getHead: () => headRef.current,
    speakText: (text, opt) => headRef.current?.speakText(text, opt),
    speakAudio: (audio, opt) => headRef.current?.speakAudio(audio, opt),
    setMood: (mood) => headRef.current?.setMood(mood),
    playGesture: (name, dur) => headRef.current?.playGesture(name, dur),
    playPose: (name, dur) => headRef.current?.playPose(name, dur),
    playAnimation: (url, opt) => headRef.current?.playAnimation(url, opt),
    showAvatar: (avatar) => headRef.current?.showAvatar(avatar),
    setView: (view, opt) => headRef.current?.setView(view, opt),
  }));

  useEffect(() => {
    if (!containerRef.current) return;

    const options = {
      ttsEndpoint: "https://eu-texttospeech.googleapis.com/v1beta1/text:synthesize",
      lipsyncModules: ["en", "fi"],
      cameraView: "upper",
      cameraRotateEnable: false,
      cameraZoomEnable: false,
      cameraPanEnable: false,
      avatarIdleEyeContact: 0,
      avatarIdleHeadMove: 0,
      modelMovementFactor: 0,
      ...avatarOptions
    };

    const headInstance = new TalkingHead(containerRef.current, options);
    headRef.current = headInstance;

    if (onInit) {
      onInit(headInstance);
    }

    return () => {
      if (headRef.current) {
        headRef.current.dispose();
        headRef.current = null;
      }
    };
  }, []);

  return (
    <div 
      ref={containerRef} 
      style={{ width: '100%', height: '100%', position: 'relative' }}
    />
  );
});

export default Avatar;
