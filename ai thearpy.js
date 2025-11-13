import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, addDoc, query, orderBy, onSnapshot, serverTimestamp, deleteDoc, getDocs } from 'firebase/firestore'; // Added deleteDoc, getDocs
import * as THREE from 'three'; // Import Three.js

// Define global variables for Firebase configuration and app ID.
// These are typically provided by the Canvas environment.
// For local development, replace these with your actual Firebase project config.
const appId = typeof __app_id !== 'undefined' ? __app_id : 'ai-therapy-app-dev'; // Changed app ID for consistency
const firebaseConfig = typeof _firebase_config !== 'undefined' ? JSON.parse(_firebase_config) : {};
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Main App component
const App = () => {
  // Firebase State
  const [db, setDb] = useState(null);
  const [auth, setAuth] = useState(null);
  const [userId, setUserId] = useState(null);
  const [userName, setUserName] = useState('Anonymous User');
  const [loadingFirebase, setLoadingFirebase] = useState(true);
  const [firebaseError, setFirebaseError] = useState(null);

  // UI State
  const [showChatModal, setShowChatModal] = useState(false);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [aiChatError, setAiChatError] = useState(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);

  // Refs
  const messagesEndRef = useRef(null);
  const attachmentButtonRef = useRef(null);
  const threeJsCanvasRef = useRef(null); // Ref for the Three.js canvas

  // Emojis for the picker
  const emojis = ['😀', '😂', '😍', '👍', '🙏', '💯', '🔥', '🎉', '💡', '🚀', '💻', '📱', '📚', '🍕', '☕', '🌟'];

  // Firebase Initialization and Authentication
  useEffect(() => {
    const initializeFirebase = async () => {
      try {
        const app = initializeApp(firebaseConfig);
        const authInstance = getAuth(app);
        const dbInstance = getFirestore(app);

        setAuth(authInstance);
        setDb(dbInstance);

        if (initialAuthToken) {
          await signInWithCustomToken(authInstance, initialAuthToken);
        } else {
          await signInAnonymously(authInstance);
        }

        onAuthStateChanged(authInstance, (user) => {
          if (user) {
            setUserId(user.uid);
            setUserName(User-${user.uid.substring(0, 6)});
          } else {
            setUserId(null);
            setUserName('Anonymous User');
          }
          setLoadingFirebase(false);
        });
      } catch (err) {
        console.error("Firebase initialization error:", err);
        setFirebaseError("Failed to connect to backend. Please try again.");
        setLoadingFirebase(false);
      }
    };

    initializeFirebase();
  }, []);

  // Fetch and Listen to AI Chat Messages (when chat modal is open and user is authenticated)
  useEffect(() => {
    if (db && userId && showChatModal) {
      // Store AI chat sessions privately for each user
      const chatSessionRef = collection(db, artifacts/${appId}/users/${userId}/therapySessions/pandaChat/messages);
      const q = query(chatSessionRef, orderBy('timestamp', 'asc'));

      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetchedMessages = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setMessages(fetchedMessages);

        // Add initial AI welcome message if chat is empty after loading
        if (fetchedMessages.length === 0 && !isAiTyping) {
            addDoc(chatSessionRef, {
                senderId: 'panda-ai',
                senderName: 'Panda',
                text: "Hi there! How can I help you? What happened today?",
                timestamp: serverTimestamp(),
            });
        }

      }, (err) => {
        console.error("Error fetching AI messages:", err);
        setAiChatError("Failed to load conversation. Please try again.");
      });

      return () => unsubscribe(); // Clean up listener on unmount or dependency change
    } else if (!showChatModal) {
      setMessages([]); // Clear messages when chat modal is closed
    }
  }, [db, userId, showChatModal, appId, isAiTyping]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isAiTyping]);

  // Send message to AI (Gemini 2.0 Flash)
  const sendToAI = async (prompt) => {
    setIsAiTyping(true);
    setAiChatError(null);

    // Add user's message to Firestore immediately
    await addDoc(collection(db, artifacts/${appId}/users/${userId}/therapySessions/pandaChat/messages), {
      senderId: userId,
      senderName: userName,
      text: prompt,
      timestamp: serverTimestamp(),
    });

    try {
      let chatHistory = [];
      // For a simple therapy session, we send the current prompt.
      // For more complex memory, you'd send a slice of messages here.
      chatHistory.push({ role: "user", parts: [{ text: prompt }] });

      const payload = { contents: chatHistory };
      const apiKey = ""; // Canvas provides this at runtime
      const apiUrl = https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey};

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (result.candidates && result.candidates.length > 0 &&
          result.candidates[0].content && result.candidates[0].content.parts &&
          result.candidates[0].content.parts.length > 0) {
        const aiText = result.candidates[0].content.parts[0].text;

        await addDoc(collection(db, artifacts/${appId}/users/${userId}/therapySessions/pandaChat/messages), {
          senderId: 'panda-ai',
          senderName: 'Panda',
          text: aiText,
          timestamp: serverTimestamp(),
        });
      } else {
        console.error("AI response structure unexpected:", result);
        setAiChatError("AI did not return a valid response.");
        await addDoc(collection(db, artifacts/${appId}/users/${userId}/therapySessions/pandaChat/messages), {
          senderId: 'panda-ai',
          senderName: 'Panda',
          text: "I'm sorry, I couldn't generate a response. Please try again.",
          timestamp: serverTimestamp(),
        });
      }
    } catch (err) {
      console.error("Error communicating with AI:", err);
      setAiChatError("Failed to get response from AI. Please check your network.");
      await addDoc(collection(db, artifacts/${appId}/users/${userId}/therapySessions/pandaChat/messages), {
        senderId: 'panda-ai',
        senderName: 'Panda',
        text: "There was an error processing your request. Please try again.",
        timestamp: serverTimestamp(),
      });
    } finally {
      setIsAiTyping(false);
    }
  };

  // Handle message submission
  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (newMessage.trim() === '' || !db || !userId || isAiTyping) {
      return;
    }
    const messageToSend = newMessage.trim();
    setNewMessage('');
    await sendToAI(messageToSend);
    setShowEmojiPicker(false); // Close emoji picker after sending
  };

  const handleEmojiClick = (emoji) => {
    setNewMessage(prevMsg => prevMsg + emoji);
  };

  const handleAttachmentClick = () => {
    setShowAttachmentMenu(prev => !prev);
    setShowEmojiPicker(false);
  };

  // Placeholder functions for attachment menu items
  const handleSendPhotoVideo = () => { alert('Photo/Video picker (Not implemented)'); setShowAttachmentMenu(false); };
  const handleSendDocument = () => { alert('Document picker (Not implemented)'); setShowAttachmentMenu(false); };
  const handleSendLocation = () => { alert('Location picker (Not implemented)'); setShowAttachmentMenu(false); };
  const handleSendPoll = () => { alert('Poll creation (Not implemented)'); setShowAttachmentMenu(false); };
  const handleSendDrawing = () => { alert('Drawing canvas (Not implemented)'); setShowAttachmentMenu(false); };

  // FIX: Function to clear chat history
  const handleClearChat = async () => {
    if (!db || !userId) {
      console.log("Database or User ID not available.");
      return;
    }
    // Using a custom modal for confirmation instead of window.confirm
    const confirmed = window.confirm("Are you sure you want to clear this conversation? This action cannot be undone.");
    if (!confirmed) {
      return;
    }

    try {
      const chatSessionRef = collection(db, artifacts/${appId}/users/${userId}/therapySessions/pandaChat/messages);
      const snapshot = await getDocs(chatSessionRef);
      const deletePromises = snapshot.docs.map(doc => deleteDoc(doc.ref));
      await Promise.all(deletePromises);
      setMessages([]); // Clear local state immediately
      // Re-add welcome message after clearing
      await addDoc(chatSessionRef, {
          senderId: 'panda-ai',
          senderName: 'Panda',
          text: "Hello! I'm your AI therapy companion. How can I help you today?",
          timestamp: serverTimestamp(),
      });
      console.log("Chat history cleared successfully.");
    } catch (err) {
      console.error("Error clearing chat:", err);
      setAiChatError("Failed to clear chat history.");
    }
  };


  // Three.js Background Animation
  useEffect(() => {
    if (!threeJsCanvasRef.current) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    const renderer = new THREE.WebGLRenderer({ canvas: threeJsCanvasRef.current, antialias: true, alpha: true }); // alpha: true for transparent background
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);

    // Set renderer's clear color to fully transparent
    renderer.setClearColor(0x000000, 0); // Transparent background for the renderer

    // Lighting - adjusted for softer, more ambient look
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8); // Brighter ambient light
    scene.add(ambientLight);
    const directionalLight1 = new THREE.DirectionalLight(0xffccaa, 0.5); // Warm light from one side
    directionalLight1.position.set(5, 10, 5).normalize();
    scene.add(directionalLight1);
    const directionalLight2 = new THREE.DirectionalLight(0xaaccff, 0.5); // Cool light from another side
    directionalLight2.position.set(-5, -10, -5).normalize();
    scene.add(directionalLight2);

    // Create multiple cute, varied shapes
    const objects = [];
    // Pastel colors inspired by the image
    const colors = [
      0xFFC0CB, // Pink
      0xA8DADC, // Light Blue
      0xFFE0B2, // Peach
      0xD3FFCE, // Light Green
      0xE6E6FA, // Lavender
      0xFFDAB9  // Peach Puff
    ];

    const geometries = [
      new THREE.SphereGeometry(1, 32, 32),
      // Using a custom rounded box geometry for a softer look
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.TorusKnotGeometry(0.5, 0.2, 100, 16)
    ];

    for (let i = 0; i < 30; i++) { // More objects for a fuller look
      const geometry = geometries[Math.floor(Math.random() * geometries.length)];
      const material = new THREE.MeshStandardMaterial({
        color: colors[Math.floor(Math.random() * colors.length)],
        roughness: 0.3, // Smoother appearance
        metalness: 0.05
      });
      const object = new THREE.Mesh(geometry, material);

      // Random scale for variety
      const scale = Math.random() * 0.8 + 0.4;
      object.scale.set(scale, scale, scale);

      // Random positions within a larger range
      object.position.x = (Math.random() - 0.5) * 30;
      object.position.y = (Math.random() - 0.5) * 30;
      object.position.z = (Math.random() - 0.5) * 30;

      // Random initial rotation
      object.rotation.x = Math.random() * Math.PI;
      object.rotation.y = Math.random() * Math.PI;

      objects.push(object);
      scene.add(object);
    }

    camera.position.z = 10; // Pull camera back for wider view

    // Animation loop
    const animate = () => {
      requestAnimationFrame(animate);

      objects.forEach(obj => {
        obj.rotation.x += 0.0005 * (obj.uuid.charCodeAt(0) % 2 === 0 ? 1 : -1); // Slow rotation
        obj.rotation.y += 0.001 * (obj.uuid.charCodeAt(1) % 2 === 0 ? 1 : -1);
        // Gentle floating motion
        obj.position.y += Math.sin(Date.now() * 0.00005 + obj.uuid.charCodeAt(2)) * 0.002;
        obj.position.x += Math.cos(Date.now() * 0.00005 + obj.uuid.charCodeAt(3)) * 0.002;
      });

      renderer.render(scene, camera);
    };

    animate();

    // Handle window resize
    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // Cleanup on component unmount
    return () => {
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      // Dispose of geometries and materials to prevent memory leaks
      objects.forEach(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
      scene.clear();
    };
  }, [threeJsCanvasRef]);


  return (
    // Main div has no background color. The 3D canvas will provide the background.
    <div className="min-h-screen text-gray-800 font-inter relative overflow-hidden">
      {/* Three.js Canvas for Background */}
      {/* Z-index -1 ensures it's behind all other content */}
      <canvas ref={threeJsCanvasRef} className="absolute inset-0 z-0"></canvas>

      {/* Main content wrapper to sit above the 3D background */}
      {/* Z-index 1 ensures it's above the 3D background */}
      <div className="relative z-10">
        {/* Navbar */}
        <nav className="flex justify-between items-center p-6 max-w-7xl mx-auto bg-transparent">
          <div className="flex items-center space-x-2">
            {/* Updated Logo for AI Therapy */}
            <img src="https://placehold.co/40x40/A8A2F0/FFFFFF?text=AI" alt="AI Therapy Logo" className="w-10 h-10" />
            <span className="text-xl font-bold text-gray-800">AI THERAPY</span> {/* Changed website name here */}
          </div>
          <div className="hidden md:flex space-x-8 text-lg font-semibold text-gray-600">
            <a href="#" className="hover:text-gray-900 transition-colors duration-200">TECH</a>
            <a href="#" className="hover:text-gray-900 transition-colors duration-200">ABOUT</a>
            <a href="#" className="hover:text-gray-900 transition-colors duration-200">BLOG</a>
          </div>
          {/* Sign Up and Sign In buttons */}
          <div className="flex items-center space-x-4">
            <button className="px-4 py-2 rounded-full bg-transparent border border-gray-400 text-gray-600 font-semibold hover:bg-gray-100 transition-colors duration-200">
              Sign Up
            </button>
            <button className="px-4 py-2 rounded-full bg-[#A8A2F0] text-white font-semibold hover:bg-[#857EF0] transition-colors duration-200">
              Sign In
            </button>
          </div>
          {/* Removed the old question mark button */}
        </nav>

        {/* Hero Section */}
        {/* Background removed from section, cards within are white */}
        <section className="py-16 px-6 max-w-7xl mx-auto bg-transparent">
          <div className="flex flex-col lg:flex-row items-center lg:items-start lg:space-x-12">
            <div className="flex-1 text-center lg:text-left mb-10 lg:mb-0">
              <h1 className="text-5xl md:text-6xl font-extrabold text-gray-900 leading-tight mb-6">
                Chat With Our AI Characters
              </h1>
              <p className="text-lg md:text-xl text-gray-700 mb-10 max-w-2xl mx-auto lg:mx-0">
                AI THERAPY offers characters for informative chats on topics like education, careers, and lifestyle. Whether for creative ideas, business strategies, or healthier living, our chatbot is here to assist.
              </p>
            </div>

            <div className="w-full lg:w-96 bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
              <h2 className="text-2xl font-bold text-gray-800 mb-4">How can I help?</h2>
              <p className="text-lg text-gray-600 mb-4">What happened today?</p>
              <img src="https://placehold.co/80x80/FFFFFF/000000?text=🐼" alt="Panda character" className="w-20 h-20 mb-6" />
              <button
                onClick={() => setShowChatModal(true)}
                className="w-full px-6 py-3 bg-[#A8A2F0] text-white font-semibold rounded-xl shadow-md hover:bg-[#857EF0] transition-colors duration-200"
                disabled={loadingFirebase || firebaseError !== null}
              >
                {loadingFirebase ? 'Connecting...' : firebaseError ? 'Error' : 'Chat With Panda'}
              </button>
              {firebaseError && <p className="text-red-500 text-sm mt-2">{firebaseError}</p>}
            </div>
          </div>

          <div className="text-center mt-20">
            <div className="flex items-center justify-center text-gray-600 text-lg font-semibold mb-6">
              <img src="https://placehold.co/30x30/FFFFFF/000000?text=💬" alt="Chat icon" className="mr-2" />
              Recent chats
            </div>
            <p className="text-gray-500 mb-8">Continue where you left off or start a new conversation.</p>
            <div className="bg-white rounded-xl shadow-lg p-6 max-w-sm mx-auto text-left">
              <p className="text-gray-500 text-sm mb-2">Today, 10:14 AM</p>
              <p className="text-gray-800 font-semibold">Feeling lonely can be really tough. It's understan...</p>
            </div>
          </div>
        </section>

        {/* What You Can Do Section */}
        {/* Background removed from section, cards within are white */}
        <section className="py-16 px-6 bg-transparent">
          <div className="max-w-7xl mx-auto">
            <h2 className="text-4xl font-bold text-center text-gray-900 mb-12">
              <img src="https://placehold.co/40x40/F8F5FF/000000?text=🤯" alt="Mind Blown Emoji" className="inline-block mr-3" />
              What you can do with our AI Chatbot
            </h2>
            <p className="text-lg text-gray-700 text-center mb-12 max-w-3xl mx-auto">
              Our AI Chatbot offers personalized support in motivation, fitness, mental health, mindfulness, and emotional well-being, helping you reach your goals and improve your life.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {/* Mental Health Support */}
              <div onClick={() => setShowChatModal(true)} className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center cursor-pointer hover:shadow-xl transition-shadow duration-300">
                <img src="https://placehold.co/100x100/A8DADC/000000?text=😊" alt="Mental Health Character" className="w-24 h-24 mb-4 rounded-full" />
                <h3 className="text-xl font-bold text-gray-800 mb-2">Mental Health Support</h3>
                <p className="text-gray-700 mb-4">Your empathetic AI counselor, equipped to support your mental health journey with expert knowledge in CBT, psychology, and therapy</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Counselor</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Mental Health</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Expert Knowledge</span>
                </div>
              </div>

              {/* Homework Hero & Learning Companion */}
              <div onClick={() => setShowChatModal(true)} className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center cursor-pointer hover:shadow-xl transition-shadow duration-300">
                <img src="https://placehold.co/100x100/D3FFCE/000000?text=📚" alt="Homework Hero Character" className="w-24 h-24 mb-4 rounded-full" />
                <h3 className="text-xl font-bold text-gray-800 mb-2">Homework Hero & Learning Companion</h3>
                <p className="text-gray-700 mb-4">Your AI homework helper that's intelligent and a great explainer, helping you with schoolwork, writing essays, and academic challenges.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Homework Helper</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Problem Solver</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Learning Assistant</span>
                </div>
              </div>

              {/* Captain Panda */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <img src="https://placehold.co/100x100/FFC0CB/000000?text=💪" alt="Captain Panda Character" className="w-24 h-24 mb-4 rounded-full" />
                <h3 className="text-xl font-bold text-gray-800 mb-2">Captain Panda</h3>
                <p className="text-gray-700 mb-4">Your tough, no-nonsense AI mentor who pushes you to take action and get results.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">AI Mentor</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Take Action</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Tough</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Get Results</span>
                </div>
              </div>

              {/* Sage Panda */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <img src="https://placehold.co/100x100/FFDAB9/000000?text=🧘" alt="Sage Panda Character" className="w-24 h-24 mb-4 rounded-full" />
                <h3 className="text-xl font-bold text-gray-800 mb-2">Self-Reflection & Mindfulness</h3>
                <p className="text-gray-700 mb-4">Your wise AI guide who leads you through self-reflection and mindfulness, helping you discover deeper insights and find peace.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Wise AI Guide</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Peace</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Mindful</span>
                </div>
              </div>

              {/* Friend Panda */}
              <div onClick={() => setShowChatModal(true)} className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center cursor-pointer hover:shadow-xl transition-shadow duration-300">
                <img src="https://placehold.co/100x100/E6E6FA/000000?text=🤝" alt="Friend Panda Character" className="w-24 h-24 mb-4 rounded-full" />
                <h3 className="text-xl font-bold text-gray-800 mb-2">Companionship & Emotional Support</h3>
                <p className="text-gray-700 mb-4">Your caring AI friend, always there to chat, share a giggle, lend an ear, and offer support, making every conversation uplifting and heartfelt.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">AI Friend</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Uplifting</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Offer Support</span>
                </div>
              </div>

              {/* Coach Panda */}
              <div onClick={() => setShowChatModal(true)} className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center cursor-pointer hover:shadow-xl transition-shadow duration-300">
                <img src="https://placehold.co/100x100/FFC0CB/000000?text=🏃" alt="Coach Panda Character" className="w-24 h-24 mb-4 rounded-full" />
                <h3 className="text-xl font-bold text-gray-800 mb-2">Coach Panda</h3>
                <p className="text-gray-700 mb-4">Your go-to AI for fitness and wellness tips, motivating you to hit your goals and stay healthy.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Coach</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Fitness</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Wellness</span>
                  <span className="bg-white text-gray-600 text-xs px-3 py-1 rounded-full">Motivating</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Why Earkick Chat Section */}
        <section className="py-16 px-6 bg-transparent">
          <div className="max-w-7xl mx-auto">
            <h2 className="text-4xl font-bold text-center text-gray-900 mb-12">
              <img src="https://placehold.co/40x40/FFFFFF/000000?text=🤔" alt="Thinking Emoji" className="inline-block mr-3" />
              Why AI THERAPY chat?
            </h2>
            <p className="text-lg text-gray-700 text-center mb-12 max-w-3xl mx-auto">
              Our AI Chatbot offers personalized support in motivation, fitness, mental health, mindfulness, and emotional well-being, helping you reach your goals and improve your life.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {/* Privacy & Security */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <div className="text-5xl mb-4">🔒</div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">Privacy & Security</h3>
                <p className="text-gray-700">Your privacy is our priority. Our AI chatbot uses advanced security measures to protect your data.</p>
              </div>

              {/* Personalized Assistance */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <div className="text-5xl mb-4">👤</div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">Personalized Assistance</h3>
                <p className="text-gray-700">Our free AI chatbot adapts to your preferences, providing a personalized user experience.</p>
              </div>

              {/* Cost-Free Service */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <div className="text-5xl mb-4">🎁</div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">Cost-Free Service</h3>
                <p className="text-gray-700">Experience high-quality conversations and support completely free of charge.</p>
              </div>

              {/* Instant Responses */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <div className="text-5xl mb-4">🙌</div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">Instant Responses</h3>
                <p className="text-gray-700">Our chatbot provides real-time responses, saving you time and ensuring efficiency.</p>
              </div>

              {/* User-Friendly Interface */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <div className="text-5xl mb-4">😌</div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">User-Friendly Interface</h3>
                <p className="text-gray-700">Our chatbot is intuitive and easy to use. Communicate effortlessly.</p>
              </div>

              {/* Cross-Platform */}
              <div className="bg-white rounded-xl shadow-lg p-6 flex flex-col items-center text-center">
                <div className="text-5xl mb-4">💻</div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">Cross-Platform</h3>
                <p className="text-gray-700">Access via desktop or mobile. Enjoy uninterrupted communication across multiple platforms.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Blog Section */}
        <section className="py-16 px-6 bg-transparent">
          <div className="max-w-7xl mx-auto">
            <h2 className="text-4xl font-bold text-center text-gray-900 mb-12">
              <img src="https://placehold.co/40x40/F8F5FF/000000?text=📖" alt="Book Emoji" className="inline-block mr-3" />
              Read our Blog
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {/* Blog Post 1 */}
              <div className="bg-white rounded-xl shadow-lg overflow-hidden">
                <img src="https://placehold.co/400x250/E0E7FF/000000?text=AI+Relationships" alt="AI Relationships Blog Image" className="w-full h-48 object-cover" />
                <div className="p-6">
                  <h3 className="text-xl font-bold text-gray-800 mb-2">AI-lationships and the Rise of AI Relationships: Code Over Chemistry?</h3>
                  <p className="text-gray-600 text-sm">A deep dive into the future of human-AI connections...</p>
                  <a href="#" className="text-[#A8A2F0] font-semibold mt-4 inline-block hover:underline">Read More</a>
                </div>
              </div>
              {/* Blog Post 2 */}
              <div className="bg-white rounded-xl shadow-lg overflow-hidden">
                <img src="https://placehold.co/400x250/E0E7FF/000000?text=Urge+Surfing" alt="Urge Surfing Blog Image" className="w-full h-48 object-cover" />
                <div className="p-6">
                  <h3 className="text-xl font-bold text-gray-800 mb-2">Urge Surfing: 6 Tips to Ride the Wave of Powerful Cravings</h3>
                  <p className="text-gray-600 text-sm">Learn effective strategies to manage intense urges and build resilience...</p>
                  <a href="#" className="text-[#A8A2F0] font-semibold mt-4 inline-block hover:underline">Read More</a>
                </div>
              </div>
              {/* Blog Post 3 */}
              <div className="bg-white rounded-xl shadow-lg overflow-hidden">
                <img src="https://placehold.co/400x250/E0E7FF/000000?text=ADHD+Frustration" alt="ADHD Frustration Blog Image" className="w-full h-48 object-cover" />
                <div className="p-6">
                  <h3 className="text-xl font-bold text-gray-800 mb-2">The Emotional Side of ADHD: 4 Hacks to Cope with Frustration</h3>
                  <p className="text-gray-600 text-sm">Practical tips for navigating the emotional challenges of ADHD...</p>
                  <a href="#" className="text-[#A8A2F0] font-semibold mt-4 inline-block hover:underline">Read More</a>
                </div>
              </div>
            </div>
          </div>
        </section>


        {/* Footer */}
        <footer className="py-10 px-6 bg-transparent">
          <div className="max-w-7xl mx-auto flex flex-col items-center justify-center space-y-6">
            <div className="flex space-x-6 text-gray-500 text-3xl">
              <a href="#" className="hover:text-gray-700 transition-colors duration-200" title="Instagram">📸</a>
              <a href="#" className="hover:text-gray-700 transition-colors duration-200" title="Facebook">📘</a>
              <a href="#" className="hover:text-gray-700 transition-colors duration-200" title="Twitter">🐦</a>
              <a href="#" className="hover:text-gray-700 transition-colors duration-200" title="YouTube">▶</a>
              <a href="#" className="hover:text-gray-700 transition-colors duration-200" title="LinkedIn">🔗</a>
            </div>
            <p className="text-gray-500 text-sm">&copy; 2024 AI THERAPY. All rights reserved.</p>
            <p className="text-gray-500 text-xs text-center">Disclaimer: This is a demonstration. For professional help, consult a licensed therapist.</p>
          </div>
        </footer>
      </div>

      {/* AI Chat Modal */}
      {showChatModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex overflow-hidden">
            {/* Left Chat List Panel */}
            <div className="w-96 bg-[#F8F5FF] border-r border-gray-200 flex flex-col">
              <div className="p-6 border-b border-gray-200 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <img src="https://placehold.co/30x30/000000/FFFFFF?text=🐼" alt="AI Therapy Logo" className="w-8 h-8" />
                  <span className="text-lg font-bold text-gray-800">AI THERAPY</span>
                </div>
                <button className="text-gray-500 hover:text-gray-700 text-2xl" title="New Chat">📝</button>
              </div>

              <div className="p-4 border-b border-gray-200">
                <button
                  onClick={() => { /* Implement new chat logic */ alert('New Chat initiated!'); }}
                  className="w-full py-3 bg-[#A8A2F0] text-white font-semibold rounded-lg hover:bg-[#857EF0] transition-colors duration-200 shadow-md"
                >
                  New Chat
                </button>
                <button
                  onClick={() => { /* Implement iOS app link */ alert('Redirecting to iOS App Store!'); }}
                  className="w-full mt-2 py-3 bg-gray-200 text-gray-700 font-semibold rounded-lg hover:bg-gray-300 transition-colors duration-200 shadow-md"
                >
                  Chat on iOS app
                </button>
              </div>

              <div className="flex-grow overflow-y-auto p-4">
                <h3 className="text-gray-600 font-semibold mb-4">Today</h3>
                <div className="bg-white rounded-xl shadow-lg p-4 text-left">
                  <p className="text-gray-500 text-sm mb-2">Today, 10:14 AM</p>
                  <p className="text-gray-800 font-semibold">Feeling lonely can be really tough. It's understan...</p>
                </div>
              </div>
            </div>

            {/* Right Conversation Panel */}
            <div className="flex-1 flex flex-col bg-[#F8F5FF]">
              {/* Conversation Header */}
              <div className="bg-white p-4 flex items-center justify-between border-b border-gray-200 shadow-sm">
                <div className="flex items-center">
                  <img src="https://placehold.co/40x40/FFFFFF/000000?text=🐼" alt="Panda" className="w-10 h-10 rounded-full mr-3" />
                  <div>
                    <h2 className="text-xl font-semibold text-gray-800">Panda</h2>
                    <p className="text-sm text-gray-500">Online</p>
                  </div>
                </div>
                <div className="flex space-x-4">
                  <button onClick={() => alert('Video Call (Not Implemented)')} className="text-gray-500 hover:text-gray-700 text-2xl" title="Video Call">📹</button>
                  <button onClick={() => alert('Voice Call (Not Implemented)')} className="text-gray-500 hover:text-gray-700 text-2xl" title="Voice Call">📞</button>
                  <button className="text-gray-500 hover:text-gray-700 text-2xl" title="Search">🔍</button>
                  <button className="text-gray-500 hover:text-gray-700 text-2xl" title="Menu">⋮</button>
                </div>
              </div>

              {/* Chat Messages Display */}
              <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-[#F8F5FF] bg-[url('https://www.transparenttextures.com/patterns/light-honeycomb.png')] bg-repeat">
                {messages.length === 0 && !isAiTyping && (
                  <div className="text-center text-gray-500 p-4">
                    <p className="mb-2">Welcome! I'm Panda, your AI companion.</p>
                    <p>How can I help you today?</p>
                  </div>
                )}
                {aiChatError && <div className="text-center text-red-500">{aiChatError}</div>}

                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={flex ${msg.senderId === userId ? 'justify-end' : 'justify-start'}}
                  >
                    <div
                      className={`max-w-[70%] p-3 rounded-xl shadow-md relative ${
                        msg.senderId === userId
                          ? 'bg-[#A8A2F0] text-white rounded-br-none' // User message (purple)
                          : 'bg-white text-gray-800 rounded-bl-none' // AI message (white)
                      }`}
                    >
                      {msg.senderId !== userId && (
                        <div className="font-semibold text-xs mb-1 text-gray-600">
                          {msg.senderName}
                        </div>
                      )}
                      <p className="text-base break-words">{msg.text}</p>
                      <div className="text-xs text-gray-500 mt-1 text-right">
                        {msg.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                ))}
                {isAiTyping && (
                  <div className="flex justify-start">
                    <div className="max-w-[70%] p-3 rounded-xl shadow-md bg-white text-gray-800 rounded-bl-none">
                      <div className="font-semibold text-xs mb-1 text-gray-600">Panda</div>
                      <p className="text-base flex items-center">
                        Panda is typing...
                        <span className="ml-2 animate-pulse">...</span>
                      </p>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} /> {/* For auto-scrolling */}
              </div>

              {/* Message Input Area */}
              <form onSubmit={handleSendMessage} className="p-4 bg-white flex items-center relative border-t border-gray-200">
                {/* Emoji Picker */}
                {showEmojiPicker && (
                  <div className="absolute bottom-full left-0 mb-2 p-2 bg-white rounded-lg shadow-lg grid grid-cols-8 gap-1 z-10 w-full max-w-sm border border-gray-200">
                    {emojis.map((emoji, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => handleEmojiClick(emoji)}
                        className="p-1 text-xl hover:bg-gray-100 rounded-md transition-colors duration-100"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                {/* Attachment Menu */}
                {showAttachmentMenu && (
                  <div
                    className="absolute bottom-full left-1/2 -translate-x-1/2 mb-4 p-4 bg-white rounded-lg shadow-lg grid grid-cols-3 gap-4 z-10 border border-gray-200"
                    style={{ minWidth: '250px' }}
                  >
                    <button onClick={handleSendPhotoVideo} className="flex flex-col items-center text-gray-600 hover:text-gray-800">
                      <span className="text-3xl">📸</span>
                      <span className="text-xs mt-1">Photo/Video</span>
                    </button>
                    <button onClick={handleSendDocument} className="flex flex-col items-center text-gray-600 hover:text-gray-800">
                      <span className="text-3xl">📄</span>
                      <span className="text-xs mt-1">Document</span>
                    </button>
                    <button onClick={handleSendLocation} className="flex flex-col items-center text-gray-600 hover:text-gray-800">
                      <span className="text-3xl">📍</span>
                      <span className="text-xs mt-1">Location</span>
                    </button>
                    <button onClick={handleSendPoll} className="flex flex-col items-center text-gray-600 hover:text-gray-800">
                      <span className="text-3xl">📊</span>
                      <span className="text-xs mt-1">Poll</span>
                    </button>
                    <button onClick={handleSendDrawing} className="flex flex-col items-center text-gray-600 hover:text-gray-800">
                      <span className="text-3xl">✍</span>
                      <span className="text-xs mt-1">Drawing</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => { setShowEmojiPicker(prev => !prev); setShowAttachmentMenu(false); }}
                  className="p-2 rounded-full text-gray-500 hover:bg-gray-100 transition-colors duration-200"
                  title="Emoji"
                >
                  😀
                </button>
                <button
                  type="button"
                  onClick={handleAttachmentClick}
                  className="ml-2 p-2 rounded-full text-gray-500 hover:bg-gray-100 transition-colors duration-200"
                  title="Attach"
                  ref={attachmentButtonRef}
                >
                  📎
                </button>
                <input
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Write your message..."
                  className="flex-1 mx-2 p-3 rounded-full bg-gray-100 text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#A8A2F0] transition-all duration-200"
                  disabled={isAiTyping || loadingFirebase || firebaseError !== null}
                />
                <button
                  type="submit"
                  className="p-3 rounded-full bg-[#A8A2F0] text-white hover:bg-[#857EF0] focus:outline-none focus:ring-2 focus:ring-[#A8A2F0] focus:ring-offset-2 focus:ring-offset-white transition-all duration-200 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={newMessage.trim() === '' || isAiTyping || loadingFirebase || firebaseError !== null}
                  title="Send"
                >
                  {newMessage.trim() === '' ? '🎤' : '➤'} {/* Microphone if empty, Send if text */}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;