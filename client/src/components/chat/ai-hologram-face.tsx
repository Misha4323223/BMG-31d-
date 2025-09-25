import { useEffect, useRef, useState } from "react";
import * as THREE from 'three';

interface AIHologramFaceProps {
  isStreaming?: boolean;
  isListening?: boolean;
  chatType?: "general" | "private" | "design" | "wholesale";
}

export default function AIHologramFace({ 
  isStreaming = false, 
  isListening = false,
  chatType = "wholesale" 
}: AIHologramFaceProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene>();
  const rendererRef = useRef<THREE.WebGLRenderer>();
  const cameraRef = useRef<THREE.PerspectiveCamera>();
  const headGroupRef = useRef<THREE.Group>();
  const animationFrameRef = useRef<number>();
  const materialRef = useRef<THREE.ShaderMaterial>();
  const wireframeMaterialRef = useRef<THREE.LineBasicMaterial>();
  const clockRef = useRef(new THREE.Clock());
  const [isInitialized, setIsInitialized] = useState(false);
  const resourcesRef = useRef<(THREE.BufferGeometry | THREE.Material | THREE.Texture)[]>([]);

  // Create realistic human head geometry
  const createHumanHeadGeometry = () => {
    // Start with sphere and sculpt into realistic head shape
    const geometry = new THREE.SphereGeometry(1, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.85);
    
    const positions = geometry.attributes.position;
    const vertices = positions.array;
    
    // Sculpt the sphere into a realistic human head
    for (let i = 0; i < vertices.length; i += 3) {
      let x = vertices[i];
      let y = vertices[i + 1]; 
      let z = vertices[i + 2];
      
      const radius = Math.sqrt(x*x + y*y + z*z);
      const phi = Math.acos(y / radius); // 0 to PI
      const theta = Math.atan2(z, x); // -PI to PI
      
      // Create human head proportions
      let newX = x;
      let newY = y;
      let newZ = z;
      
      // Forehead area (top of head)
      if (y > 0.4) {
        const factor = 1 - (y - 0.4) * 0.3;
        newX *= factor;
        newZ *= 0.9; // Flatten back of head
      }
      
      // Face area (front-facing)
      if (z > 0 && y > -0.2) {
        // Flatten face
        newZ *= 0.85;
        
        // Eye area indentations
        if (Math.abs(x) > 0.25 && Math.abs(x) < 0.5 && y > 0.1 && y < 0.35) {
          newZ *= 0.92; // Eye socket depth
        }
        
        // Nose protrusion  
        if (Math.abs(x) < 0.15 && y > 0.0 && y < 0.25) {
          newZ *= 1.08; // Nose sticks out
        }
        
        // Cheekbone area
        if (Math.abs(x) > 0.3 && Math.abs(x) < 0.6 && y > -0.1 && y < 0.2) {
          newZ *= 1.02; // Slight cheekbone protrusion
        }
      }
      
      // Jaw and chin area
      if (y < -0.1 && y > -0.7) {
        const jawFactor = 1 - Math.abs(y + 0.1) * 0.3;
        newX *= (0.8 + jawFactor * 0.2); // Narrow jaw
        
        // Chin point
        if (y < -0.4) {
          const chinFactor = 1 - Math.abs(x) * 1.5;
          newX *= Math.max(0.5, chinFactor);
          newZ *= 1.05; // Chin forward
        }
      }
      
      // Back of head - rounder
      if (z < -0.5) {
        newZ *= 0.8;
      }
      
      // Neck area
      if (y < -0.7) {
        newX *= 0.6; // Narrow neck
        newZ *= 0.7;
      }
      
      vertices[i] = newX;
      vertices[i + 1] = newY;
      vertices[i + 2] = newZ;
    }
    
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    resourcesRef.current.push(geometry);
    
    return geometry;
  };

  // Create facial features geometry
  const createFacialFeatures = () => {
    const featuresGroup = new THREE.Group();
    
    // Eyes
    const eyeGeometry = new THREE.RingGeometry(0.06, 0.08, 16);
    const eyeMaterial = new THREE.MeshBasicMaterial({ 
      transparent: true, 
      opacity: 0, 
      side: THREE.DoubleSide 
    });
    
    const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    leftEye.position.set(-0.25, 0.2, 0.7);
    leftEye.rotation.x = -0.1;
    featuresGroup.add(leftEye);
    
    const rightEye = new THREE.Mesh(eyeGeometry.clone(), eyeMaterial.clone());
    rightEye.position.set(0.25, 0.2, 0.7);
    rightEye.rotation.x = -0.1;
    featuresGroup.add(rightEye);
    
    // Nose outline
    const noseGeometry = new THREE.CylinderGeometry(0.03, 0.04, 0.2, 8);
    const nose = new THREE.Mesh(noseGeometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }));
    nose.position.set(0, 0.05, 0.75);
    nose.rotation.x = 0.2;
    featuresGroup.add(nose);
    
    // Mouth
    const mouthGeometry = new THREE.TorusGeometry(0.12, 0.015, 8, 16, Math.PI);
    const mouth = new THREE.Mesh(mouthGeometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }));
    mouth.position.set(0, -0.15, 0.7);
    mouth.rotation.x = Math.PI;
    featuresGroup.add(mouth);
    
    resourcesRef.current.push(eyeGeometry, eyeMaterial, noseGeometry, mouthGeometry);
    return featuresGroup;
  };

  // Holographic scan line shader
  const createHolographicShader = () => {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      uniforms: {
        time: { value: 0.0 },
        color: { value: new THREE.Color(0x00ffff) },
        scanlineSize: { value: 15.0 },
        hologramBrightness: { value: 1.5 },
        signalSpeed: { value: 0.45 },
        fresnelAmount: { value: 0.45 },
        fresnelOpacity: { value: 1.0 },
        hologramOpacity: { value: 0.8 }
      },
      vertexShader: `
        varying vec3 vPosition;
        varying vec3 vNormal;
        varying vec2 vUv;
        varying vec3 vViewDirection;
        uniform float time;
        uniform float signalSpeed;
        
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vPosition = worldPosition.xyz;
          vViewDirection = normalize(cameraPosition - vPosition);
          
          // Subtle glitch effect
          vec3 pos = position;
          float glitchStrength = 0.01;
          float glitchSpeed = time * signalSpeed * 8.0;
          
          pos.x += sin(pos.y * 20.0 + glitchSpeed) * glitchStrength;
          pos.y += sin(pos.z * 15.0 + glitchSpeed * 1.3) * glitchStrength;
          
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float time;
        uniform vec3 color;
        uniform float scanlineSize;
        uniform float hologramBrightness;
        uniform float signalSpeed;
        uniform float fresnelAmount;
        uniform float fresnelOpacity;
        uniform float hologramOpacity;
        
        varying vec3 vPosition;
        varying vec3 vNormal;
        varying vec2 vUv;
        varying vec3 vViewDirection;
        
        void main() {
          // Fresnel effect for edge glow
          float fresnel = 1.0 - dot(vNormal, vViewDirection);
          fresnel = pow(fresnel, fresnelAmount * 3.0);
          
          // Horizontal scan lines - the key effect
          float scanlinePattern = sin(vPosition.y * scanlineSize + time * signalSpeed * 8.0);
          scanlinePattern = (scanlinePattern + 1.0) * 0.5; // Normalize to 0-1
          scanlinePattern = smoothstep(0.2, 0.8, scanlinePattern);
          
          // Secondary scan lines for density
          float scanlinePattern2 = sin(vPosition.y * scanlineSize * 2.0 + time * signalSpeed * 6.0);
          scanlinePattern2 = (scanlinePattern2 + 1.0) * 0.5;
          scanlinePattern2 *= 0.3;
          
          // Combine scan lines
          float scanlines = scanlinePattern + scanlinePattern2;
          
          // Signal interference for realism
          float signal = sin(time * signalSpeed * 20.0) * 0.1 + 0.9;
          
          // Combine fresnel and scan lines
          float intensity = (fresnel * fresnelOpacity * 2.0) + (scanlines * 0.8);
          intensity *= signal * hologramBrightness;
          
          vec3 finalColor = color * intensity;
          float alpha = intensity * hologramOpacity;
          
          // Ensure we don't get too dim
          alpha = max(alpha, fresnel * 0.3);
          
          gl_FragColor = vec4(finalColor, alpha);
        }
      `
    });
    
    resourcesRef.current.push(material);
    return material;
  };

  // Create wireframe material
  const createWireframeMaterial = () => {
    const material = new THREE.LineBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      opacity: 0.4,
      linewidth: 1
    });
    
    resourcesRef.current.push(material);
    return material;
  };

  // Initialize the scene
  useEffect(() => {
    if (!mountRef.current || isInitialized) return;

    try {
      // Scene setup
      const scene = new THREE.Scene();
      sceneRef.current = scene;

      // Camera
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
      camera.position.set(0, 0.2, 3);
      camera.lookAt(0, 0, 0);
      cameraRef.current = camera;

      // Renderer
      const renderer = new THREE.WebGLRenderer({ 
        antialias: true, 
        alpha: true,
        powerPreference: "high-performance"
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setClearColor(0x000000, 0);
      rendererRef.current = renderer;

      // Create head geometry and materials
      const headGeometry = createHumanHeadGeometry();
      const holographicMaterial = createHolographicShader();
      const wireframeMaterial = createWireframeMaterial();
      
      materialRef.current = holographicMaterial;
      wireframeMaterialRef.current = wireframeMaterial;

      // Create head group
      const headGroup = new THREE.Group();
      
      // Solid holographic mesh for scan lines
      const solidHead = new THREE.Mesh(headGeometry, holographicMaterial);
      headGroup.add(solidHead);
      
      // Wireframe overlay for structure
      const wireframeGeometry = new THREE.WireframeGeometry(headGeometry);
      const wireframeHead = new THREE.LineSegments(wireframeGeometry, wireframeMaterial);
      headGroup.add(wireframeHead);
      
      // Add facial features
      const facialFeatures = createFacialFeatures();
      headGroup.add(facialFeatures);
      
      // Position and scale
      headGroup.scale.set(1.2, 1.2, 1.2);
      headGroup.position.set(0, -0.1, 0);
      
      headGroupRef.current = headGroup;
      scene.add(headGroup);

      // Add subtle ambient light
      const ambientLight = new THREE.AmbientLight(0x004466, 0.1);
      scene.add(ambientLight);

      mountRef.current.appendChild(renderer.domElement);
      setIsInitialized(true);

      // Animation loop
      const animate = () => {
        if (!renderer || !scene || !camera) return;

        animationFrameRef.current = requestAnimationFrame(animate);

        const time = clockRef.current.getElapsedTime();
        
        // Update shader uniforms
        if (holographicMaterial) {
          holographicMaterial.uniforms.time.value = time;
        }
        
        // Subtle head movement
        if (headGroup) {
          headGroup.rotation.y = Math.sin(time * 0.2) * 0.05;
          headGroup.rotation.x = Math.sin(time * 0.15) * 0.02;
          headGroup.position.y = -0.1 + Math.sin(time * 0.8) * 0.02;
        }

        renderer.render(scene, camera);
      };

      animate();

    } catch (error) {
      console.error('Error initializing hologram:', error);
    }

    // Cleanup
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      
      resourcesRef.current.forEach(resource => {
        if ('dispose' in resource) {
          resource.dispose();
        }
      });
      
      if (rendererRef.current && mountRef.current?.contains(rendererRef.current.domElement)) {
        mountRef.current.removeChild(rendererRef.current.domElement);
        rendererRef.current.dispose();
      }
    };
  }, []);

  // Handle resize
  useEffect(() => {
    const handleResize = () => {
      if (!rendererRef.current || !cameraRef.current || !mountRef.current) return;
      
      const width = mountRef.current.clientWidth;
      const height = mountRef.current.clientHeight;
      
      cameraRef.current.aspect = width / height;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(width, height);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    if (mountRef.current) {
      resizeObserver.observe(mountRef.current);
      handleResize();
    }

    return () => resizeObserver.disconnect();
  }, [isInitialized]);

  // Update material based on props
  useEffect(() => {
    if (materialRef.current && wireframeMaterialRef.current) {
      // Set colors based on chat type
      let color = new THREE.Color(0x00ffff);
      switch (chatType) {
        case "wholesale":
          color = new THREE.Color(0x00ffff);
          break;
        case "design":
          color = new THREE.Color(0xff00ff);
          break;
        case "private":
          color = new THREE.Color(0x00ff00);
          break;
        default:
          color = new THREE.Color(0x0099ff);
      }
      
      materialRef.current.uniforms.color.value = color;
      wireframeMaterialRef.current.color = color;
      
      // Update effects based on state
      if (isStreaming) {
        materialRef.current.uniforms.signalSpeed.value = 0.8;
        materialRef.current.uniforms.hologramBrightness.value = 1.8;
      } else if (isListening) {
        materialRef.current.uniforms.signalSpeed.value = 0.3;
        materialRef.current.uniforms.hologramBrightness.value = 1.2;
      } else {
        materialRef.current.uniforms.signalSpeed.value = 0.45;
        materialRef.current.uniforms.hologramBrightness.value = 1.5;
      }
    }
  }, [isStreaming, isListening, chatType]);

  return (
    <div className="w-full h-full relative">
      <div 
        ref={mountRef} 
        className="w-full h-full overflow-hidden"
        style={{ 
          minHeight: '300px',
          background: 'radial-gradient(circle at center, rgba(0,30,60,0.3) 0%, rgba(0,0,0,0.9) 100%)'
        }}
      />
      
      {/* Status indicator */}
      <div className="absolute bottom-2 left-2 text-xs text-cyan-400 opacity-60">
        {isStreaming ? "● ПЕРЕДАЧА ДАННЫХ" : isListening ? "● АНАЛИЗ СИГНАЛА" : "● В СЕТИ"}
      </div>
    </div>
  );
}