# 릴스 소리를 직접 합성한다(저작권 걱정 없음). 사용: python3 sound.py <out.wav>
import sys, wave
import numpy as np
R=48000; N=int(17.4*R); o=np.zeros((N,2)); rng=np.random.default_rng(4)
def put(x,t,g=1,pan=0):
    i=int(t*R); x=x[:max(0,N-i)]
    o[i:i+len(x),0]+=x*g*(1-max(0,pan)); o[i:i+len(x),1]+=x*g*(1+min(0,pan))
T=lambda d: np.arange(int(d*R))/R
hz=lambda m: 440*2**((m-69)/12)
def pluck(m,d=.9):
    t=T(d); f=hz(m); return (np.sin(2*np.pi*f*t)*np.exp(-5*t)+.35*np.sin(2*np.pi*f*3.99*t)*np.exp(-16*t))*np.minimum(1,t/.004)
def bass(m,d): t=T(d); f=hz(m); return np.tanh(1.6*np.sin(2*np.pi*f*t))*np.minimum(1,t/.01)*np.exp(-2.2*t)
def kick(g=1): t=T(.28); return np.sin(2*np.pi*(48*t+5.2*(1-np.exp(-28*t))))*np.exp(-13*t)*g
def noise(d,k,lo=0):
    n=rng.standard_normal(int(d*R)); n=np.diff(n,prepend=0) if lo==0 else np.convolve(n,np.ones(lo)/lo,'same'); return n*np.exp(-k*T(d))
B=60/112
for bar in range(8):
    t0=bar*4*B
    if t0>14.3: break
    root,ch=[(41,(65,69,72,76)),(43,(67,71,74,77)),(40,(64,67,71,74)),(45,(64,69,72,76))][bar%4]
    for k,b in enumerate((0,.75,1.5,2,2.75,3.5)): put(pluck(ch[(k*3+bar)%4]+(12 if k%3==2 else 0)),t0+b*B,.13,(-.35,.35)[k%2])
    for m in ch[:3]: put(pluck(m-12,1.6),t0,.07)
    for b in (0,1.5,2.5): put(bass(root,.5),t0+b*B,.17)
    for b in range(4):
        if t0+b*B<14.3:
            put(kick(),t0+b*B,.34); put(noise(.05,90),t0+(b+.5)*B,.035,.2)
            if b%2: put(noise(.14,30,3),t0+b*B,.10)
# 화면과 맞춘 소리
def thud(t,g): put(kick(),t,g); put(noise(.09,45,8),t,g*.8)
thud(.32,.8); thud(1.25,.75)
for a in (2.4,3.3):
    for i in range(5): put(noise(.03,190,2),a+i*.14,.17,(-.2,.2)[i%2])      # 입력
put(pluck(84,.4),4.32,.22)                                                    # 누름
for i,m in enumerate((77,81,84,89)): put(pluck(m,1.1),4.55+i*.06,.2)          # 결론
for i,m in enumerate((69,65)): put(pluck(m,1),7.6+i*.14,.24)                  # 아직
for i in range(12): put(pluck(65+i,.12),10.5+i*.065,.09)                       # 슬라이더
for i in range(20): put(noise(.045,70,2),11.95+i*.06,.10+.03*(i%2))          # 인쇄
thud(float(sys.argv[2]) if len(sys.argv)>2 else 13.25,.9)                      # 도장
for i,m in enumerate((65,69,72,77,81)): put(pluck(m,2),14.65+i*.05,.22)
for t in (1.8,7.05,9.85,14.25):
    n=noise(.5,0,14)*np.sin(np.pi*T(.5)/.5)**2; put(n,t,.5)
f=int(.7*R); o[-f:]*=np.linspace(1,0,f)[:,None]
o=np.tanh(o*1.7); o*=.68/np.abs(o).max()
w=wave.open(sys.argv[1],'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(R); w.writeframes((o*32767).astype('<i2').tobytes()); w.close()
